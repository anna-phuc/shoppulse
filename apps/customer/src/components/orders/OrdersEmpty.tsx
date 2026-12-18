import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

/** Minh hoạ tự vẽ: hộp giấy mở nắp với vài nét lấp lánh. Màu theo `currentColor` nên đúng cả dark mode. */
function EmptyBoxIllustration() {
  return (
    <Box
      component="svg"
      viewBox="0 0 160 120"
      aria-hidden="true"
      focusable="false"
      sx={{ width: 160, height: 120, color: 'primary.main' }}
    >
      <ellipse cx="80" cy="106" rx="52" ry="7" fill="currentColor" opacity="0.12" />
      <path d="M36 52 L80 66 L124 52 L124 94 L80 108 L36 94 Z" fill="currentColor" opacity="0.18" />
      <path
        d="M36 52 L80 66 L124 52 M80 66 L80 108 M36 52 L36 94 L80 108 L124 94 L124 52"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M36 52 L22 36 L64 24 L80 40 M124 52 L138 36 L96 24 L80 40"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M80 8 L80 18 M62 14 L67 22 M98 14 L93 22"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.6"
      />
    </Box>
  );
}

/** Trạng thái rỗng của một tab: minh hoạ + câu thân thiện. */
export function OrdersEmpty({ text }: { text: string }) {
  return (
    <Box sx={{ textAlign: 'center', py: 5, px: 2 }}>
      <EmptyBoxIllustration />
      <Typography color="text.secondary" sx={{ mt: 2, maxWidth: 360, mx: 'auto' }}>
        {text}
      </Typography>
    </Box>
  );
}
