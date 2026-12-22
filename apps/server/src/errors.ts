export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (code: string, message?: string) => new ApiError(400, code, message);
export const unauthorized = (code = 'auth.unauthorized', message?: string) => new ApiError(401, code, message);
export const forbidden = (code: string, message?: string) => new ApiError(403, code, message);
export const notFound = (code = 'common.not_found', message?: string) => new ApiError(404, code, message);
export const conflict = (code: string, message?: string) => new ApiError(409, code, message);
export const tooMany = (code = 'common.rate_limited', message?: string) => new ApiError(429, code, message);
