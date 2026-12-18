/** An error meant for the person or agent calling, with a stable code. */
export class BinancioError extends Error {
  readonly code: string;
  readonly userFacing = true;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BinancioError";
    this.code = code;
  }
}
