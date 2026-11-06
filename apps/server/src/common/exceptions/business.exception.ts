import { HttpException, HttpStatus } from '@nestjs/common';

export class BusinessException extends HttpException {
  readonly code: number;

  constructor(
    message: string | number,
    code: number | string = HttpStatus.BAD_REQUEST,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
  ) {
    if (typeof message === 'number') {
      const actualCode = message;
      const actualMessage = String(code);
      super({ code: actualCode, message: actualMessage }, actualCode);
      this.code = actualCode;
    } else {
      const actualCode = typeof code === 'number' ? code : HttpStatus.BAD_REQUEST;
      super({ code: actualCode, message }, status);
      this.code = actualCode;
    }
  }
}
