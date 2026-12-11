import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
if (existsSync(".env")) {
  console.log(".env already exists; left unchanged.");
} else {
  let text = readFileSync(".env.example", "utf8");
  text = text.replace("JWT_SECRET=CHANGE_ME", `JWT_SECRET=${randomBytes(48).toString("hex")}`);
  writeFileSync(".env", text, { mode: 0o600 });
  console.log("Created .env with random secrets. Add your MongoDB/Google/SMTP settings privately.");
}
