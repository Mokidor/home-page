import { describe, expect, it } from "vitest";

import {
  checkFetchUrl,
  isBlockedIPv6,
  isPrivateIPv4,
  parseIPv4,
} from "./ssrf-guard";

const priv = (host: string) => {
  const v = parseIPv4(host);
  expect(v, `${host} should parse as IPv4`).not.toBeNull();
  return isPrivateIPv4(v!);
};

describe("parseIPv4", () => {
  it("parses dotted quads and rejects non-IPv4", () => {
    expect(parseIPv4("0.0.0.0")).toBe(0);
    expect(parseIPv4("255.255.255.255")).toBe(0xffffffff);
    expect(parseIPv4("8.8.8.8")).toBe(((8 << 24) | (8 << 16) | (8 << 8) | 8) >>> 0);
    expect(parseIPv4("256.1.1.1")).toBeNull();
    expect(parseIPv4("1.2.3")).toBeNull();
    expect(parseIPv4("example.com")).toBeNull();
    expect(parseIPv4("::1")).toBeNull();
  });
});

describe("isPrivateIPv4", () => {
  it("flags private / reserved ranges", () => {
    for (const h of [
      "0.0.0.0",
      "10.0.0.1",
      "10.255.255.255",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.0.1",
      "169.254.169.254", // cloud metadata
      "172.16.0.1",
      "172.31.255.255",
      "192.168.0.1",
      "192.168.1.1",
      "198.18.0.1",
      "224.0.0.1", // multicast
      "255.255.255.255",
    ]) {
      expect(priv(h), `${h} must be private`).toBe(true);
    }
  });

  it("allows routable public addresses", () => {
    for (const h of [
      "8.8.8.8",
      "1.1.1.1",
      "13.107.21.200", // bing edge (example)
      "172.15.255.255", // just below 172.16/12
      "172.32.0.1", // just above 172.16/12
      "100.63.255.255", // just below CGNAT
    ]) {
      expect(priv(h), `${h} must be public`).toBe(false);
    }
  });
});

describe("isBlockedIPv6", () => {
  it("blocks loopback / ULA / link-local / mapped-private", () => {
    expect(isBlockedIPv6("::1")).toBe(true);
    expect(isBlockedIPv6("::")).toBe(true);
    expect(isBlockedIPv6("fc00::1")).toBe(true);
    expect(isBlockedIPv6("fd12:3456::1")).toBe(true); // fd00::/8 ⊂ fc00::/7
    expect(isBlockedIPv6("fe80::1")).toBe(true);
    expect(isBlockedIPv6("::ffff:192.168.1.1")).toBe(true);
    expect(isBlockedIPv6("::ffff:10.0.0.1")).toBe(true);
    expect(isBlockedIPv6("::ffff:c0a8:101")).toBe(true); // canonical hex form of 192.168.1.1
  });

  it("allows public IPv6", () => {
    expect(isBlockedIPv6("2606:4700:4700::1111")).toBe(false); // cloudflare
    expect(isBlockedIPv6("2001:4860:4860::8888")).toBe(false); // google
    expect(isBlockedIPv6("::ffff:8.8.8.8")).toBe(false); // mapped public
    expect(isBlockedIPv6("::ffff:808:808")).toBe(false); // canonical hex of 8.8.8.8
  });
});

describe("checkFetchUrl", () => {
  it("accepts https URLs to public hosts", () => {
    expect(checkFetchUrl("https://www.bing.com/HPImageArchive.aspx?n=1").ok).toBe(true);
    expect(checkFetchUrl("https://8.8.8.8/x.json").ok).toBe(true);
    expect(checkFetchUrl("https://[2606:4700:4700::1111]/w").ok).toBe(true);
  });

  it("rejects non-https and invalid URLs", () => {
    expect(checkFetchUrl("http://www.bing.com/x")).toEqual({ ok: false, reason: "not-https" });
    expect(checkFetchUrl("ftp://x.com/a")).toEqual({ ok: false, reason: "not-https" });
    expect(checkFetchUrl("javascript:alert(1)")).toEqual({ ok: false, reason: "not-https" });
    expect(checkFetchUrl("not a url").ok).toBe(false);
  });

  it("rejects internal hostnames", () => {
    expect(checkFetchUrl("https://localhost/x").reason).toBe("blocked-host");
    expect(checkFetchUrl("https://app.internal/x").reason).toBe("blocked-host");
    expect(checkFetchUrl("https://db.local/x").reason).toBe("blocked-host");
    expect(checkFetchUrl("https://metadata.google.internal/x").reason).toBe("blocked-host");
  });

  it("rejects private / reserved IP literals", () => {
    expect(checkFetchUrl("https://127.0.0.1/x").reason).toBe("private-ip");
    expect(checkFetchUrl("https://10.1.2.3/x").reason).toBe("private-ip");
    expect(checkFetchUrl("https://192.168.0.1/x").reason).toBe("private-ip");
    expect(checkFetchUrl("https://169.254.169.254/latest/meta-data").reason).toBe("private-ip");
    expect(checkFetchUrl("https://[::1]/x").reason).toBe("private-ip");
    expect(checkFetchUrl("https://[fe80::1]/x").reason).toBe("private-ip");
    expect(checkFetchUrl("https://[::ffff:192.168.1.1]/x").reason).toBe("private-ip");
  });
});
