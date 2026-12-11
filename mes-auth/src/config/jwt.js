import jwt from "jsonwebtoken";
export function signToken(user, tokenId, config) {
  return jwt.sign({ userId: user._id.toString(), userType: user.userType, version: user.authVersion ?? 0 }, config.JWT_SECRET, {
    algorithm: "HS256", expiresIn: "7d", issuer: "mes-auth", audience: "mes-web", jwtid: tokenId,
  });
}
export function verifyToken(token, config) {
  return jwt.verify(token, config.JWT_SECRET, { algorithms: ["HS256"], issuer: "mes-auth", audience: "mes-web" });
}
