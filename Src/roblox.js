const crypto = require("node:crypto");
const express = require("express");
const { Pool } = require("pg");

const GROUP_ID = "98950517";

// Cargos do grupo Roblox -> cargos correspondentes do Discord.
// Sócios e Visitante ficam fora do sincronizador.
const DEFAULT_ROLE_MAP = {
  "[CR] Criador": "1583150661686530088",
  "[SC] Sub Criador": "1583150665398489138",
  "[ADM] Administração": "1583150596834463814",
  "[PRES] Presidente": "1583150562071810209",
  "[V-PRES] Vice-Presidente": "1583150835540430908",
  "[CGEX] Corregedoria Geral do Exército": "1583150734780928142",
  "[MAR] Marechal": "1583150822362058856",
  "[CMDT] Comandante": "1583150589074735244",
  "[SUB-CMDT] Subcomandante": "1583150593202065418",
  "[ER] Elite Real": "1583151008010207493",
  "[ES] Elite Secreta": "1583151014599721160",
  "[EM] Elite Militar": "1583151018701758474",
  "[GENE] General do exército": "1583151027018801262",
  "[GEND] General de Divisão": "1583151031657697311",
  "[GENB] General de Brigada": "1583151035592216627",
  "[CEL] Coronel": "1583151043393355877",
  "[TENCEL] Tenente Coronel": "1583151052721623101",
  "[MAJ] Major": "1583151060326031410",
  "[CAP] Capitão": "1583151074527813834",
  "[1-TEN] Primeiro Tenente": "1583151093565759592",
  "[2-TEN] Segundo Tenente": "1583151097332105276",
  "[ASP] Aspirante a oficial": "1583151102021476422",
  "[CT] Cadete": "1583151144681738402",
  "[ST] Subtenente": "1583151157285486622",
  "[1-SGT] Primeiro Sargento": "1583151161144250663",
  "[2-SGT] Segundo Sargento": "1583151164831310026",
  "[3-SGT] Terceiro Sargento": "1583151169189183530",
  "[CB] Cabo": "1583151178626113596",
  "[SLD] Soldado": "1583151182711492739",
  "[REC] Recruta": "1583151186477842573"
};
const app = express();
let discordClient = null;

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
  await pool.query(`
    CREATE TABLE IF NOT EXISTS roblox_oauth_states (
      state TEXT PRIMARY KEY,
      discord_user_id TEXT NOT NULL,
      code_verifier TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mission_daily (
      discord_user_id TEXT NOT NULL,
      mission_date DATE NOT NULL,
      missions JSONB NOT NULL,
      progress JSONB NOT NULL DEFAULT '{}'::jsonb,
      claimed BOOLEAN NOT NULL DEFAULT FALSE,
      PRIMARY KEY (discord_user_id, mission_date)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS economy_accounts (
      discord_user_id TEXT PRIMARY KEY,
      balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
      daily_claimed_at TIMESTAMPTZ
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS axc_transfers (
      id UUID PRIMARY KEY, sender_id TEXT NOT NULL, receiver_id TEXT NOT NULL,
      amount BIGINT NOT NULL CHECK (amount > 0), expires_at TIMESTAMPTZ NOT NULL,
      sender_accepted BOOLEAN NOT NULL DEFAULT FALSE, receiver_accepted BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function getLinkedAccount(discordUserId) {
  await ensureDatabase();
  const result = await pool.query(
    "SELECT roblox_username FROM roblox_links WHERE discord_user_id = $1",
    [discordUserId]
  );
  return result.rows[0]?.roblox_username || null;
}

async function createLink(discordUserId) {
  await ensureDatabase();

  const state = crypto.randomBytes(32).toString("base64url");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

  await pool.query(
    `INSERT INTO roblox_oauth_states (state, discord_user_id, code_verifier, expires_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '15 minutes')`,
    [state, discordUserId, verifier]
  );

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

async function syncDiscordRoles(discordUserId, guild) {
  await ensureDatabase();

  const result = await pool.query(
    "SELECT roblox_user_id, roblox_username FROM roblox_links WHERE discord_user_id = $1",
    [discordUserId]
  );
  if (!result.rowCount) {
    return { ok: false, message: "Sua conta Roblox ainda não está vinculada." };
  }

  const roleMap = DEFAULT_ROLE_MAP;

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
      message: `Sua patente Roblox é "${rankName}", mas ela ainda não foi mapeada para um cargo do Discord.`
    };
  }

  const member = await guild.members.fetch(discordUserId);
  const configuredRoleIds = Object.values(roleMap).map(String);
  const rolesToRemove = member.roles.cache.filter(
    (role) => configuredRoleIds.includes(role.id) && role.id !== String(targetRoleId)
  );

  if (rolesToRemove.size) await member.roles.remove(rolesToRemove);
  await member.roles.add(String(targetRoleId));

  const rankEntry = Object.keys(roleMap).find((entry) => entry.endsWith(` ${rankName}`));
  const rankPrefix = rankEntry ? rankEntry.slice(0, rankEntry.indexOf(" ")) : "";

  return {
    ok: true,
    member,
    username: linked.roblox_username,
    rankName,
    rankPrefix
  };
}

async function unlinkAccount(discordUserId, guild) {
  await ensureDatabase();

  const result = await pool.query(
    "SELECT roblox_username FROM roblox_links WHERE discord_user_id = $1",
    [discordUserId]
  );
  if (!result.rowCount) {
    return { ok: false, message: "Você não possui uma conta Roblox vinculada." };
  }

  const roleMap = DEFAULT_ROLE_MAP;

  const member = await guild.members.fetch(discordUserId);
  const configuredRoleIds = [...new Set(Object.values(roleMap).map(String))];
  const rolesToRemove = member.roles.cache.filter((role) => configuredRoleIds.includes(role.id));

  if (rolesToRemove.size) {
    await member.roles.remove(rolesToRemove, "Conta Roblox desvinculada pelo próprio usuário");
  }

  await pool.query(
    "DELETE FROM roblox_links WHERE discord_user_id = $1",
    [discordUserId]
  );

  return { ok: true, username: result.rows[0].roblox_username };
}

function startWebServer(client) {
  discordClient = client;
  const port = Number(process.env.PORT || 3000);
  app.get("/", (_req, res) => res.send("Sentinela do Axel online."));

  app.get("/roblox/callback", async (req, res) => {
    const { code, state, error } = req.query;
    if (error) return res.status(400).send("A autorização Roblox foi cancelada. Volte ao Discord e tente novamente.");
    if (typeof state !== "string" || typeof code !== "string") {
      return res.status(400).send("Retorno OAuth inválido. Volte ao Discord e tente novamente.");
    }

    try {
      await ensureDatabase();
      const pendingResult = await pool.query(
        `DELETE FROM roblox_oauth_states
         WHERE state = $1 AND expires_at > NOW()
         RETURNING discord_user_id, code_verifier`,
        [state]
      );
      if (!pendingResult.rowCount) {
        await pool.query("DELETE FROM roblox_oauth_states WHERE expires_at <= NOW()");
        return res.status(400).send("Esse link expirou ou já foi utilizado. Volte ao Discord e gere outro.");
      }
      const pending = {
        discordUserId: pendingResult.rows[0].discord_user_id,
        verifier: pendingResult.rows[0].code_verifier
      };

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
      if (!user.sub || !/^\d+$/.test(String(user.sub))) {
        throw new Error("O Roblox retornou um identificador de usuário inválido.");
      }

      const username = user.preferred_username || user.name || "Roblox";
      await pool.query(
        `INSERT INTO roblox_links (discord_user_id, roblox_user_id, roblox_username)
         VALUES ($1, $2, $3)
         ON CONFLICT (discord_user_id)
         DO UPDATE SET roblox_user_id = EXCLUDED.roblox_user_id,
                       roblox_username = EXCLUDED.roblox_username,
                       linked_at = NOW()`,
        [pending.discordUserId, String(user.sub), username]
      );

      if (!discordClient) throw new Error("Cliente Discord ainda não está disponível.");
      const guild = await discordClient.guilds.fetch(process.env.DISCORD_GUILD_ID);
      const sync = await syncDiscordRoles(pending.discordUserId, guild);
      if (!sync.ok) {
        return res.status(200).send(`<h2>Conta Roblox vinculada!</h2><p>${sync.message}</p><p>Avise a administração para corrigir a sincronização dos cargos.</p>`);
      }

      res.send(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sentinela do Axel</title><body style="font-family:Arial,sans-serif;background:#111;color:#eee;padding:32px"><h2>Verificação concluída!</h2><p>Conta Roblox: <strong>${username.replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}</strong></p><p>Os cargos foram atualizados.</p><p>Você já pode voltar ao Discord.</p></body></html>`);
    } catch (err) {
      console.error("Erro no callback Roblox:", err);
      res.status(500).send("Não foi possível concluir a verificação. Volte ao Discord e gere um novo link.");
    }
  });

  app.listen(port, () => console.log(`Servidor OAuth ativo na porta ${port}`));
}


async function addEconomyBalance(discordUserId, amount) {
  await ensureDatabase();
  if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("A quantidade deve ser um inteiro positivo.");
  const result = await pool.query(
    "INSERT INTO economy_accounts (discord_user_id, balance) VALUES ($1, $2) ON CONFLICT (discord_user_id) DO UPDATE SET balance = economy_accounts.balance + EXCLUDED.balance RETURNING balance",
    [discordUserId, amount]
  );
  return Number(result.rows[0].balance);
}

async function removeEconomyBalance(discordUserId, amount) {
  await ensureDatabase();
  if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("A quantidade deve ser um inteiro positivo.");
  const result = await pool.query(
    "UPDATE economy_accounts SET balance = balance - $2 WHERE discord_user_id = $1 AND balance >= $2 RETURNING balance",
    [discordUserId, amount]
  );
  if (!result.rows.length) throw new Error("Saldo insuficiente para remover essa quantidade.");
  return Number(result.rows[0].balance);
}

async function getEconomyBalance(discordUserId) {
  await ensureDatabase();
  await pool.query(
    "INSERT INTO economy_accounts (discord_user_id) VALUES ($1) ON CONFLICT (discord_user_id) DO NOTHING",
    [discordUserId]
  );
  const result = await pool.query(
    "SELECT balance FROM economy_accounts WHERE discord_user_id = $1",
    [discordUserId]
  );
  return Number(result.rows[0]?.balance || 0);
}

async function claimDaily(discordUserId) {
  await ensureDatabase();

  // Random integer from 800 to 2000, with lower values more likely.
  // Squaring a uniform roll biases the result toward the lower end.
  const roll = crypto.randomInt(1_000_000) / 1_000_000;
  const reward = 800 + Math.floor(1200 * (1 - Math.sqrt(1 - roll)));

  const result = await pool.query(
    `INSERT INTO economy_accounts (discord_user_id, balance, daily_claimed_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (discord_user_id) DO UPDATE
       SET balance = economy_accounts.balance + EXCLUDED.balance,
           daily_claimed_at = NOW()
       WHERE economy_accounts.daily_claimed_at IS NULL
          OR (economy_accounts.daily_claimed_at AT TIME ZONE 'America/Fortaleza')::date
             < (NOW() AT TIME ZONE 'America/Fortaleza')::date
     RETURNING balance, daily_claimed_at`,
    [discordUserId, reward]
  );

  if (result.rowCount) {
    return {
      claimed: true,
      reward,
      balance: Number(result.rows[0].balance),
      claimedAt: result.rows[0].daily_claimed_at
    };
  }

  const current = await pool.query(
    `SELECT balance,
            ((date_trunc('day', NOW() AT TIME ZONE 'America/Fortaleza') + INTERVAL '1 day')
              AT TIME ZONE 'America/Fortaleza') AS next_reset
     FROM economy_accounts WHERE discord_user_id = $1`,
    [discordUserId]
  );
  const remainingMs = Math.max(0, new Date(current.rows[0].next_reset).getTime() - Date.now());
  return {
    claimed: false,
    balance: Number(current.rows[0].balance),
    remainingMs
  };
}


function getFortalezaDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

async function getDailyMissions(discordUserId, catalog) {
  await ensureDatabase();
  const date = getFortalezaDate();
  const current = await pool.query(
    "SELECT missions, progress, claimed FROM mission_daily WHERE discord_user_id = $1 AND mission_date = $2",
    [discordUserId, date]
  );
  if (current.rowCount) return { ...current.rows[0], date };

  const shuffled = [...catalog];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const missions = shuffled.slice(0, 3);
  const created = await pool.query(
    `INSERT INTO mission_daily (discord_user_id, mission_date, missions)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (discord_user_id, mission_date) DO NOTHING
     RETURNING missions, progress, claimed`,
    [discordUserId, date, JSON.stringify(missions)]
  );
  if (created.rowCount) return { ...created.rows[0], date };
  const retry = await pool.query(
    "SELECT missions, progress, claimed FROM mission_daily WHERE discord_user_id = $1 AND mission_date = $2",
    [discordUserId, date]
  );
  return { ...retry.rows[0], date };
}

async function addMissionProgress(discordUserId, missionId, amount = 1) {
  await ensureDatabase();
  const date = getFortalezaDate();
  await pool.query(
    `UPDATE mission_daily
     SET progress = jsonb_set(
       progress,
       ARRAY[$3::text],
       to_jsonb(COALESCE((progress->>$3)::integer, 0) + $4),
       true
     )
     WHERE discord_user_id = $1 AND mission_date = $2 AND claimed = FALSE
       AND missions @> $5::jsonb`,
    [discordUserId, date, missionId, amount, JSON.stringify([{ id: missionId }])]
  );
}

async function claimMissionRewards(discordUserId) {
  await ensureDatabase();
  const date = getFortalezaDate();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      "SELECT missions, progress, claimed FROM mission_daily WHERE discord_user_id = $1 AND mission_date = $2 FOR UPDATE",
      [discordUserId, date]
    );
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return { ok: false, reason: "missing" };
    }
    const row = result.rows[0];
    if (row.claimed) {
      await client.query("ROLLBACK");
      return { ok: false, reason: "claimed" };
    }
    const completed = row.missions.filter(m => (Number(row.progress?.[m.id]) || 0) >= m.goal);
    if (!completed.length) {
      await client.query("ROLLBACK");
      return { ok: false, reason: "incomplete" };
    }
    const reward = completed.reduce((sum, m) => sum + m.reward, 0);
    await client.query(
      "INSERT INTO economy_accounts (discord_user_id, balance) VALUES ($1, $2) ON CONFLICT (discord_user_id) DO UPDATE SET balance = economy_accounts.balance + EXCLUDED.balance",
      [discordUserId, reward]
    );
    await client.query(
      "UPDATE mission_daily SET claimed = TRUE WHERE discord_user_id = $1 AND mission_date = $2",
      [discordUserId, date]
    );
    const balance = await client.query(
      "SELECT balance FROM economy_accounts WHERE discord_user_id = $1",
      [discordUserId]
    );
    await client.query("COMMIT");
    return { ok: true, reward, balance: Number(balance.rows[0].balance), completed };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}


async function createTransfer(senderId, receiverId, amount, expiresMinutes = 5) {
  await ensureDatabase();
  if (senderId === receiverId) throw new Error("Você não pode transferir AXC para si mesmo.");
  if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("O valor deve ser um inteiro positivo.");
  if (!Number.isInteger(expiresMinutes) || expiresMinutes < 1 || expiresMinutes > 30) throw new Error("A expiração deve ser entre 1 e 30 minutos.");
  await pool.query("INSERT INTO economy_accounts (discord_user_id) VALUES ($1), ($2) ON CONFLICT DO NOTHING", [senderId, receiverId]);
  if (await getEconomyBalance(senderId) < amount) throw new Error("Saldo insuficiente.");
  const q = await pool.query("INSERT INTO axc_transfers (id,sender_id,receiver_id,amount,expires_at) VALUES ($1,$2,$3,$4,NOW()+($5 * INTERVAL '1 minute')) RETURNING id", [crypto.randomUUID(),senderId,receiverId,amount,expiresMinutes]);
  return { id:q.rows[0].id };
}
async function respondTransfer(id, userId, action) {
  await ensureDatabase();
  const db=await pool.connect();
  try {
    await db.query("BEGIN");
    const q=await db.query("SELECT * FROM axc_transfers WHERE id=$1 FOR UPDATE",[id]);
    if(!q.rowCount){await db.query("ROLLBACK");return {ok:false,reason:"missing"};}
    const t=q.rows[0];
    if(userId!==t.sender_id && userId!==t.receiver_id){await db.query("ROLLBACK");return {ok:false,reason:"unauthorized"};}
    if(t.status!=="pending"){await db.query("ROLLBACK");return {ok:false,reason:t.status};}
    if(new Date(t.expires_at).getTime()<=Date.now()){await db.query("UPDATE axc_transfers SET status='expired' WHERE id=$1",[id]);await db.query("COMMIT");return {ok:false,reason:"expired"};}
    if(action==="decline"){await db.query("UPDATE axc_transfers SET status='declined' WHERE id=$1",[id]);await db.query("COMMIT");return {ok:true,status:"declined"};}
    const col=userId===t.sender_id?"sender_accepted":"receiver_accepted";
    if(t[col]){
      await db.query("UPDATE axc_transfers SET "+col+"=FALSE WHERE id=$1",[id]);
      await db.query("COMMIT");
      return {ok:true,status:"reset",senderId:t.sender_id,receiverId:t.receiver_id,amount:t.amount,expiresAt:t.expires_at};
    }
    await db.query("UPDATE axc_transfers SET "+col+"=TRUE WHERE id=$1",[id]);
    const a=await db.query("SELECT sender_accepted,receiver_accepted FROM axc_transfers WHERE id=$1",[id]);
    if(!a.rows[0].sender_accepted||!a.rows[0].receiver_accepted){await db.query("COMMIT");return {ok:true,status:"waiting"};}
    await db.query("INSERT INTO economy_accounts (discord_user_id) VALUES ($1),($2) ON CONFLICT DO NOTHING",[t.sender_id,t.receiver_id]);
    const ac=await db.query("SELECT discord_user_id,balance FROM economy_accounts WHERE discord_user_id=ANY($1::text[]) ORDER BY discord_user_id FOR UPDATE",[[t.sender_id,t.receiver_id]]);
    const sender=ac.rows.find(x=>x.discord_user_id===t.sender_id);
    if(!sender||BigInt(sender.balance)<BigInt(t.amount)){await db.query("UPDATE axc_transfers SET status='insufficient_funds' WHERE id=$1",[id]);await db.query("COMMIT");return {ok:false,reason:"insufficient_funds"};}
    await db.query("UPDATE economy_accounts SET balance=balance-$1 WHERE discord_user_id=$2",[t.amount,t.sender_id]);
    await db.query("UPDATE economy_accounts SET balance=balance+$1 WHERE discord_user_id=$2",[t.amount,t.receiver_id]);
    await db.query("UPDATE axc_transfers SET status='completed' WHERE id=$1",[id]);
    await db.query("COMMIT");return {ok:true,status:"completed"};
  } catch(e){await db.query("ROLLBACK");throw e;} finally{db.release();}
}
module.exports = { createLink, getLinkedAccount, syncDiscordRoles, unlinkAccount, addEconomyBalance, removeEconomyBalance, getEconomyBalance, claimDaily, getDailyMissions, addMissionProgress, claimMissionRewards, createTransfer, respondTransfer, startWebServer };
