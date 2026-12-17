import { redirect } from 'next/navigation';

/** Trang gốc: vào danh sách đơn (AuthGate chuyển tới `/login` nếu chưa đăng nhập). */
export default function HomePage() {
  redirect('/orders');
}
