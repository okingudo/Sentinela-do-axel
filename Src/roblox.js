const crypto = require("node:crypto");
const express = require("express");
const { Pool } = require("pg");

const GROUP_ID = "98950517";
const pendingLinks = new Map();
const app = express();

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }
    })
  : null;

async function ensureDatabase() {
  if (!pool) throw new Error("DATABASE_URL não configurada.");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS roblox_links (
      discord_user_id TEXT PRIMARY KEY,
      roblox_user_id TEXT NOT NULL,
      roblox_username TEXT NOT NULL,
      linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

function createLink(discordUserId) {
  const state = crypto.randomBytes(32).toString("base64url");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

  pendingLinks.set(state, {
    discordUserId,
    verifier,
    expiresAt: Date.now() + 10 * 60 * 1000
  });

  const url = new URL("https://apis.roblox.com/oauth/v1/authorize");
  url.search = new URLSearchParams({
    client_id: process.env.ROBLOX_CLIENT_ID,
    redirect_uri: process.env.ROBLOX_REDIRECT_URI,
    scope: "openid profile",
    response_type: "code",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  }).toString();

  return url.toString();
}

app.get("/roblox/callback", async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.status(400).send("A autorização Roblox foi cancelada. Volte ao Discord e tente novamente.");
  if (typeof state !== "string" || typeof code !== "string") {
    return res.status(400).send("Retorno OAuth inválido. Volte ao Discord e tente novamente.");
  }

  const pending = pendingLinks.get(state);
  pendingLinks.delete(state);
  if (!pending || pending.expiresAt < Date.now()) {
    return res.status(400).send("Essa tentativa expirou. Volte ao Discord e clique em Verificar novamente.");
  }

  try {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: process.env.ROBLOX_REDIRECT_URI,
      client_id: process.env.ROBLOX_CLIENT_ID,
      client_secret: process.env.ROBLOX_CLIENT_SECRET,
      code_verifier: pending.verifier
    });

    const tokenResponse = await fetch("https://apis.roblox.com/oauth/v1/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    });
    if (!tokenResponse.ok) throw new Error("Falha ao trocar o código OAuth.");
    const tokenData = await tokenResponse.json();

    const userResponse = await fetch("https://apis.roblox.com/oauth/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    if (!userResponse.ok) throw new Error("Falha ao consultar o perfil Roblox.");
    const user = await userResponse.json();

    await ensureDatabase();
    await pool.query(
      `INSERT INTO roblox_links (discord_user_id, roblox_user_id, roblox_username)
       VALUES ($1, $2, $3)
       ON CONFLICT (discord_user_id)
       DO UPDATE SET roblox_user_id = EXCLUDED.roblox_user_id,
                     roblox_username = EXCLUDED.roblox_username,
                     linked_at = NOW()`,
      [pending.discordUserId, String(user.sub), user.preferred_username || user.name || "Roblox"]
    );

    res.send("<h2>Conta Roblox vinculada!</h2><p>Você já pode voltar ao Discord e clicar em Atualizar cargos.</p>");
  } catch (err) {
    console.error("Erro no callback Roblox:", err);
    res.status(500).send("Não foi possível concluir a vinculação. Volte ao Discord e tente novamente.");
  }
});

async function syncDiscordRoles(discordUserId, guild) {
  await ensureDatabase();

  const result = await pool.query(
    "SELECT roblox_user_id, roblox_username FROM roblox_links WHERE discord_user_id = $1",
    [discordUserId]
  );
  if (!result.rowCount) {
    return { ok: false, message: "Sua conta Roblox ainda não está vinculada. Clique em Verificar primeiro." };
  }

  const mappingText = process.env.ROBLOX_ROLE_MAP;
  if (!mappingText) {
    return { ok: false, message: "A configuração ROBLOX_ROLE_MAP ainda não foi definida pelo administrador." };
  }

  let roleMap;
  try {
    roleMap = JSON.parse(mappingText);
  } catch {
    return { ok: false, message: "A configuração ROBLOX_ROLE_MAP está inválida." };
  }

  const linked = result.rows[0];
  const groupsResponse = await fetch(
    `https://groups.roblox.com/v2/users/${encodeURIComponent(linked.roblox_user_id)}/groups/roles`
  );
  if (!groupsResponse.ok) {
    return { ok: false, message: "Não consegui consultar os grupos Roblox agora. Tente novamente." };
  }

  const groupsData = await groupsResponse.json();
  const membership = (groupsData.data || []).find(
    (entry) => String(entry.group?.id) === GROUP_ID
  );
  if (!membership) {
    return { ok: false, message: `A conta Roblox vinculada (${linked.roblox_username}) não está no grupo do EB do Axel.` };
  }

  const rankName = membership.role?.name;
  const targetRoleId = roleMap[rankName];
  if (!targetRoleId) {
    return {
      ok: false,
      message: `Sua patente Roblox é **${rankName}**, mas ela ainda não foi mapeada para um cargo do Discord.`
    };
  }

  const member = await guild.members.fetch(discordUserId);
  const configuredRoleIds = Object.values(roleMap).map(String);
  const rolesToRemove = member.roles.cache.filter(
    (role) => configuredRoleIds.includes(role.id) && role.id !== String(targetRoleId)
  );

  if (rolesToRemove.size) await member.roles.remove(rolesToRemove);
  await member.roles.add(String(targetRoleId));

  return {
    ok: true,
    message: `Cargos atualizados! Roblox: **${linked.roblox_username}** | Patente: **${rankName}**.`
  };
}

function startWebServer() {
  const port = Number(process.env.PORT || 3000);
  app.get("/", (_req, res) => res.send("Sentinela do Axel online."));
  app.listen(port, () => console.log(`Servidor OAuth ativo na porta ${port}`));
}

module.exports = { createLink, syncDiscordRoles, startWebServer };
