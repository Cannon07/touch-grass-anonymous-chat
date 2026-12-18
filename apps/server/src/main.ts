import { DEFAULT_OTP_TEMPLATE } from "@touch-grass/shared";
import { buildApp } from "./app.ts";
import { config, rules } from "./config.ts";
import { connect, migrate } from "./db.ts";
import { rememberCode } from "./dev.ts";
import { UserError } from "./errors.ts";
import { sendEvolutionText } from "./evolution.ts";

const hasEvolution = Boolean(config.evolutionUrl && config.evolutionKey);
if (config.production && !config.devTools && !hasEvolution) {
  throw new Error("Configure EVOLUTION_API_URL and EVOLUTION_API_KEY to send OTPs in production.");
}

const sql = connect(config.databaseUrl);
await migrate(sql);
const app = await buildApp(sql, {
  sendCode: async (phone, code) => {
    if (hasEvolution) {
      const [row] = await sql<{ otp_template: string }[]>`select otp_template from identity.admin_settings where id = 1`;
      const tpl = row?.otp_template || DEFAULT_OTP_TEMPLATE;
      let text = tpl.replaceAll("{{code}}", code);
      if (!text.includes(code)) text = `${text}\n\n${code}`;
      const sent = await sendEvolutionText(phone, text);
      if (!sent.ok) {
        throw new UserError(502, "otp_send_failed", "Could not send login code via WhatsApp right now. Check the Evolution Go connection and try again.");
      }
      return;
    }
    if (config.devTools) rememberCode(code);
    console.log(`Login code for ${phone}: ${code}`);
  },
});
const host = process.env.HOST ?? "0.0.0.0";
await app.listen({ port: config.port, host });
console.log(`Server ready on http://${host}:${config.port}${config.devTools ? " (developer tools on)" : ""}`);
console.log(`The nearby list opens with ${rules.crowdMinimum} other people around.`);
if (config.skipLoginCode) console.log("Login codes are off: any phone number signs straight in.");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close();
    await sql.end();
    process.exit(0);
  });
}
