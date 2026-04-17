interface JwtPayload {
  token_type: string;
  exp: number;
  iat: number;
  jti: string;
  user_id: string;
  created_at: string;
  customer_uuid: string;
}

export function decodeJwt(token: string): JwtPayload {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) {
    throw new Error("Invalid JWT format");
  }
  try {
    const payload = Buffer.from(parts[1], "base64url").toString("utf-8");
    return JSON.parse(payload);
  } catch {
    throw new Error("Invalid JWT: could not decode payload");
  }
}

export function getTokenExpiry(token: string): Date {
  const payload = decodeJwt(token);
  return new Date(payload.exp * 1000);
}

export function isTokenExpired(token: string): boolean {
  return getTokenExpiry(token) < new Date();
}

export function getTokenInfo(token: string) {
  const payload = decodeJwt(token);
  const expiresAt = new Date(payload.exp * 1000);
  const now = Date.now();
  return {
    userId: payload.user_id,
    customerUuid: payload.customer_uuid,
    expiresAt,
    createdAt: payload.created_at,
    isExpired: expiresAt.getTime() < now,
    daysUntilExpiry: Math.max(
      0,
      Math.ceil((expiresAt.getTime() - now) / (1000 * 60 * 60 * 24))
    ),
  };
}
