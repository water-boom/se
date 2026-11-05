import { HttpException, HttpStatus } from '@nestjs/common';

export class BusinessException extends HttpException {
  readonly code: number;

  constructor(message: string, code: number = HttpStatus.BAD_REQUEST, status: HttpStatus = HttpStatus.BAD_REQUEST) {
    super({ code, message }, status);
    this.code = code;
  }
}
