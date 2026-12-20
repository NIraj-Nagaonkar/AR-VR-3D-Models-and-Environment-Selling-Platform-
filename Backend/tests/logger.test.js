const { Writable } = require("stream");
const pino = require("pino");

describe("Structured logger redaction (4.12)", () => {
  test("redacts sensitive fields from JSON log output", () => {
    const lines = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(chunk.toString("utf8"));
        cb();
      },
    });

    const testLogger = pino(
      {
        level: "info",
        redact: {
          paths: ["password", "token", "cardNumber", "cvv", "req.headers.authorization", "req.headers.cookie"],
          censor: "[REDACTED]",
        },
      },
      stream
    );

    testLogger.info(
      {
        password: "super-secret-password",
        token: "jwt-secret-token",
        cardNumber: "4111111111111111",
        cvv: "123",
        req: { headers: { authorization: "Bearer abc", cookie: "ather_token=xyz" } },
      },
      "audit test"
    );

    const parsed = JSON.parse(lines.join(""));
    expect(parsed.password).toBe("[REDACTED]");
    expect(parsed.token).toBe("[REDACTED]");
    expect(parsed.cardNumber).toBe("[REDACTED]");
    expect(parsed.cvv).toBe("[REDACTED]");
    expect(parsed.req.headers.authorization).toBe("[REDACTED]");
    expect(parsed.req.headers.cookie).toBe("[REDACTED]");
  });
});
