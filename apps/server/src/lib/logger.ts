/** Logger tối thiểu; mặc định là console, test truyền bản giả để kiểm tra và giữ output gọn. */
export type Logger = {
  info: (message: string) => void;
  error: (message: string, error?: unknown) => void;
};

export const consoleLogger: Logger = {
  info: (message) => console.log(message),
  error: (message, error) => console.error(message, error),
};
