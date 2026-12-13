import bcrypt from 'bcryptjs';

/** Cost 10 (D-007): đủ chậm để chống dò, đủ nhanh cho demo trên gói miễn phí. */
export const BCRYPT_COST = 10;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

let dummyHash: Promise<string> | undefined;

/**
 * So sánh với một hash giả khi email không tồn tại, để thời gian phản hồi gần bằng
 * trường hợp sai mật khẩu (khó dò email nào có tài khoản). Hash giả tạo một lần, lười.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= bcrypt.hash('shoppulse-dummy-password', BCRYPT_COST);
  await bcrypt.compare(password, await dummyHash);
  return false;
}
