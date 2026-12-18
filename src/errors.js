/** An error meant for the person or agent calling, with a stable code. */
export class BinancioError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BinancioError";
    this.code = code;
    this.userFacing = true;
  }
}
