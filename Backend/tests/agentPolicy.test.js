describe("Agent auto-approve policy (4.9)", () => {
  const prevEnv = process.env.NODE_ENV;
  const prevAuto = process.env.AGENT_AUTO_APPROVE;

  afterEach(() => {
    process.env.NODE_ENV = prevEnv;
    process.env.AGENT_AUTO_APPROVE = prevAuto;
    jest.resetModules();
  });

  test("refuses AGENT_AUTO_APPROVE=true in production", () => {
    process.env.NODE_ENV = "production";
    process.env.AGENT_AUTO_APPROVE = "true";
    jest.resetModules();
    expect(() => require("../src/Modules/Agent/agent.policy")).toThrow(/forbidden/i);
  });

  test("allows AGENT_AUTO_APPROVE=false in production", () => {
    process.env.NODE_ENV = "production";
    process.env.AGENT_AUTO_APPROVE = "false";
    jest.resetModules();
    const policy = require("../src/Modules/Agent/agent.policy");
    expect(policy.isAutoApproveEnabled()).toBe(false);
  });
});
