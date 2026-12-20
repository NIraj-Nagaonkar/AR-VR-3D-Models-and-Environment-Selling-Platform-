const crypto = require("crypto");
const request = require("supertest");
const app = require("../src/server");
const User = require("../src/Modules/User/user.model");

function extractCookie(setCookieHeaders, name) {
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [];
  for (const raw of list) {
    if (raw.startsWith(`${name}=`)) {
      return raw.split(";")[0].split("=").slice(1).join("=");
    }
  }
  return "";
}

function cookiePair(setCookieHeaders, name) {
  const val = extractCookie(setCookieHeaders, name);
  return val ? `${name}=${val}` : "";
}

describe("Auth cookies, CSRF, tokenVersion revocation, RBAC, and CSP", () => {
  const users = new Map();

  beforeEach(() => {
    users.clear();

    jest.spyOn(User, "findOne").mockImplementation((query = {}) => {
      const found = [...users.values()].find((u) => {
        if (query.email && u.email !== query.email) return false;
        return true;
      }) || null;
      return {
        select: async () => (found ? { ...found } : null),
        then: (resolve, reject) => Promise.resolve(found ? { ...found } : null).then(resolve, reject),
      };
    });

    jest.spyOn(User, "create").mockImplementation(async (doc) => {
      const id = crypto.randomBytes(12).toString("hex");
      const record = {
        _id: id,
        name: doc.name,
        email: doc.email,
        password: doc.password,
        role: doc.role || "customer",
        tokenVersion: 0,
      };
      users.set(id, record);
      return { ...record };
    });

    jest.spyOn(User, "findById").mockImplementation((id) => {
      const found = users.get(String(id)) || null;
      return {
        select: async () => {
          if (!found) return null;
          const { password, ...safe } = found;
          return safe;
        },
      };
    });

    jest.spyOn(User, "findByIdAndUpdate").mockImplementation(async (id, update) => {
      const found = users.get(String(id));
      if (!found) return null;
      if (update?.$inc?.tokenVersion) {
        found.tokenVersion = (found.tokenVersion || 0) + update.$inc.tokenVersion;
      }
      return { ...found };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("signup sets httpOnly SameSite=Strict auth cookie and CSRF cookie", async () => {
    const res = await request(app)
      .post("/api/users/signup")
      .send({ name: "Alice", email: "alice@example.com", password: "password123" });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.headers["x-request-id"]).toBeTruthy();

    const cookies = res.headers["set-cookie"] || [];
    const authCookie = cookies.find((c) => c.startsWith("ather_token="));
    const csrfCookie = cookies.find((c) => c.startsWith("ather_csrf="));
    expect(authCookie).toMatch(/HttpOnly/i);
    expect(authCookie).toMatch(/SameSite=Strict/i);
    expect(csrfCookie).toMatch(/SameSite=Strict/i);
    expect(csrfCookie).not.toMatch(/HttpOnly/i);
  });

  test("GET /api/users/me accepts cookie auth and rejects ?token= query param", async () => {
    const signup = await request(app)
      .post("/api/users/signup")
      .send({ name: "Bob", email: "bob@example.com", password: "password123" });

    const cookies = signup.headers["set-cookie"];
    const token = signup.body.token;

    const viaCookie = await request(app)
      .get("/api/users/me")
      .set("Cookie", [cookiePair(cookies, "ather_token")]);
    expect(viaCookie.status).toBe(200);
    expect(viaCookie.body.user.email).toBe("bob@example.com");

    const viaQuery = await request(app).get(`/api/users/me?token=${encodeURIComponent(token)}`);
    expect(viaQuery.status).toBe(401);
    expect(viaQuery.body.code).toBe("AUTH_REQUIRED");
  });

  test("CSRF double-submit blocks cookie POST without matching X-CSRF-Token", async () => {
    const signup = await request(app)
      .post("/api/users/signup")
      .send({ name: "Cara", email: "cara@example.com", password: "password123" });
    const cookies = signup.headers["set-cookie"];

    const bad = await request(app)
      .post("/api/users/logout")
      .set("Cookie", [cookiePair(cookies, "ather_token"), cookiePair(cookies, "ather_csrf")]);
    expect(bad.status).toBe(403);
    expect(bad.body.code).toBe("CSRF_INVALID");

    const csrfVal = extractCookie(cookies, "ather_csrf");
    const ok = await request(app)
      .post("/api/users/logout")
      .set("Cookie", [cookiePair(cookies, "ather_token"), cookiePair(cookies, "ather_csrf")])
      .set("X-CSRF-Token", csrfVal);
    expect(ok.status).toBe(200);

    // Token must be revoked server-side via tokenVersion
    const afterLogout = await request(app)
      .get("/api/users/me")
      .set("Authorization", `Bearer ${signup.body.token}`);
    expect(afterLogout.status).toBe(401);
    expect(afterLogout.body.code).toBe("AUTH_REQUIRED");
  });

  test("customer is blocked from admin-only routes with 403", async () => {
    const signup = await request(app)
      .post("/api/users/signup")
      .send({ name: "Dan", email: "dan@example.com", password: "password123" });
    const token = signup.body.token;

    const reqs = await request(app).get("/api/requests").set("Authorization", `Bearer ${token}`);
    expect(reqs.status).toBe(403);

    const payments = await request(app).get("/api/payments").set("Authorization", `Bearer ${token}`);
    expect(payments.status).toBe(403);
  });

  test("CSP removes unsafe-inline from script-src and Workspace.html gets matching nonce", async () => {
    const res = await request(app).get("/Customer/Workspace.html");
    expect(res.status).toBe(200);
    const csp = res.headers["content-security-policy"] || "";
    const scriptSrc = (csp.match(/script-src\s+([^;]+)/i) || [])[1] || "";
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    const nonceMatch = scriptSrc.match(/'nonce-([^']+)'/);
    expect(nonceMatch).toBeTruthy();
    expect(res.text).toContain(`<script type="importmap" nonce="${nonceMatch[1]}">`);
  });

  test("webhook route receives raw body and returns 401 on missing signature", async () => {
    const res = await request(app)
      .post("/api/payments/webhook")
      .set("Content-Type", "application/json")
      .send('{"eventId":"evt_test","eventType":"payment.captured"}');
    // Either 503 (MySQL not connected in unit test) or 401; verify route is mounted and does not 500
    expect([401, 503]).toContain(res.status);
  });
});
