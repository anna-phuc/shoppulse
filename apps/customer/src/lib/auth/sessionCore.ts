import { createApiFetch, type ApiFetch, type SessionRefreshResult } from './apiFetch';
import { loginRequest, type LoginResult } from './loginRequest';
import { logoutRequest } from './logoutRequest';
import type { CustomerSession, CustomerUser } from './session';
import {
  createSessionRefresher,
  refreshCall,
  type RefreshOutcome,
  type SessionRefresher,
} from './sessionRefresher';

/**
 * Vì sao phiên kết thúc: `signedOut` người dùng bấm đăng xuất (về `/login`, không nhớ trang đang
 * xem); `expired` server từ chối refresh (về `/login?next=<trang hiện tại>`).
 */
export type SessionEndReason = 'signedOut' | 'expired';

/** Báo cho React những gì cần render: người dùng (khi có phiên) hoặc phiên đã kết thúc. */
export type SessionListener = {
  onSession: (user: CustomerUser) => void;
  onEnded: (reason: SessionEndReason) => void;
};

/**
 * Phần không phải UI của phiên khách (D-117): giữ access token **ngoài** state React, refresher có
 * mutex (D-104) và `apiFetch`. `AuthProvider` tạo một instance cho cả đời provider (`useState` lười),
 * nên mọi hàm ở đây có identity cố định; đổi token chỉ ghi trường `token`, không ai re-render.
 */
export class SessionCore {
  private token: string | null = null;
  /** Tăng mỗi khi phiên bắt đầu/kết thúc: kết quả refresh của phiên cũ tới muộn thì bị bỏ. */
  private epoch = 0;
  private readonly refresher: SessionRefresher;
  readonly apiFetch: ApiFetch;

  constructor(
    private readonly apiUrl: string,
    private readonly listener: SessionListener,
  ) {
    this.refresher = createSessionRefresher(refreshCall(apiUrl));
    this.apiFetch = createApiFetch({
      apiUrl,
      getToken: this.getAccessToken,
      refreshSession: this.refreshSession,
      onSessionEnded: () => this.end('expired'),
    });
  }

  readonly getAccessToken = (): string | null => this.token;

  /** Một request `/auth/refresh` dùng chung cho mọi người gọi đồng thời; không đổi phiên. */
  readonly refresh = (): Promise<RefreshOutcome> => this.refresher.refresh();

  /** Mở phiên mới (đăng nhập, khôi phục lúc khởi động). */
  readonly start = (session: CustomerSession): void => {
    this.epoch += 1;
    this.apply(session);
  };

  /** Kết thúc phiên phía client (không gọi server): refresh bị từ chối. */
  readonly end = (reason: SessionEndReason = 'expired'): void => {
    this.epoch += 1;
    this.token = null;
    this.listener.onEnded(reason);
  };

  /** Làm mới phiên đang dùng; `refreshed` → `getAccessToken()` đã trả token mới. */
  readonly refreshSession = async (): Promise<SessionRefreshResult> => {
    const epoch = this.epoch;
    const outcome = await this.refresher.refresh();
    // Đăng xuất / đăng nhập lại trong lúc chờ: kết quả này không thuộc phiên hiện tại.
    if (epoch !== this.epoch) return 'unavailable';
    if (outcome.kind === 'customer') {
      this.apply(outcome.session);
      return 'refreshed';
    }
    return outcome.kind;
  };

  readonly login = async (email: string, password: string): Promise<LoginResult> => {
    const result = await loginRequest(this.apiUrl, email, password);
    if (result.ok) this.start(result.session);
    return result;
  };

  /**
   * Gọi server trước rồi mới xoá phiên: nếu xoá trước, người dùng đăng nhập lại ngay có thể bị
   * response xoá cookie của lần logout này ghi đè cookie mới.
   */
  readonly logout = async (): Promise<void> => {
    await logoutRequest(this.apiUrl);
    this.end('signedOut');
  };

  private apply(session: CustomerSession): void {
    this.token = session.accessToken;
    this.listener.onSession(session.user);
  }
}
