/** Nguồn thời gian inject được, để test token hết hạn mà không cần sleep. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();
