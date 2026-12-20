module.exports = {
  testEnvironment: "node",
  testMatch: ["**/Backend/tests/**/*.test.js"],
  setupFiles: ["<rootDir>/Backend/tests/setupEnv.js"],
  testTimeout: 30000,
  clearMocks: true,
};
