require("dotenv").config();
const { createHash } = require("node:crypto");

const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder
} = require("discord.js");
const { createLink, getLinkedAccount, syncDiscordRoles, getEconomyBalance, addEconomyBalance, removeEconomyBalance, claimDaily, getDailyMissions, addMissionProgress, claimMissionRewards, createTransfer, respondTransfer, startWebServer } = require("./roblox");

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.GuildVoiceStates],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction]
});


const MISSION_CATALOG = [{"id":"messages20","name":"Enviar 20 mensagens","goal":20,"reward":200},{"id":"voice15","name":"Participar de call por 15 minutos","goal":900,"reward":1000},{"id":"react5","name":"Reagir a 5 mensagens","goal":5,"reward":100},{"id":"commands3","name":"Usar 3 comandos do Sentinela","goal":3,"reward":150},{"id":"group30","name":"Participar de call com 2+ pessoas por 30 minutos","goal":1800,"reward":2500},{"id":"group15","name":"Participar de call com 2+ pessoas por 15 minutos","goal":900,"reward":1250},{"id":"voice30","name":"Participar de call por 30 minutos","goal":1800,"reward":2000},{"id":"with10","name":"Ficar 10 minutos em call com outra pessoa","goal":600,"reward":600},{"id":"kissback","name":"Receber a retribuição de um beijo","goal":1,"reward":700},{"id":"voice60","name":"Participar de call por 1 hora","goal":3600,"reward":5000},{"id":"group60","name":"Participar de call com 2+ pessoas por 1 hora","goal":3600,"reward":6000},{"id":"with5","name":"Ficar 5 minutos em call com outra pessoa","goal":300,"reward":300},{"id":"voice5","name":"Participar de call por 5 minutos","goal":300,"reward":200},{"id":"mic20","name":"Ficar 20 minutos em call com microfone ativo","goal":1200,"reward":3500},{"id":"received3","name":"Receber 3 reações em uma mensagem","goal":3,"reward":600}];
const missionPanelTimers = new Map();

function startMissionAutoUpdate(userId, updatePanel) {
  const panelId = `${userId}:${Date.now()}:${Math.random()}`;
  let updating = false;

  const timer = setInterval(async () => {
    if (updating) return;
    updating = true;
    try {
      await updatePanel(await showMissions(userId));
    } catch (error) {
      console.error("Erro ao atualizar painel de missões:", error);
      clearInterval(timer);
      missionPanelTimers.delete(panelId);
    } finally {
      updating = false;
    }
  }, 10000);

  // Tokens de interação do Discord expiram após 15 minutos.
  const timeout = setTimeout(() => {
    clearInterval(timer);
    missionPanelTimers.delete(panelId);
  }, 14 * 60 * 1000);

  timer.unref?.();
  timeout.unref?.();
  missionPanelTimers.set(panelId, { timer, timeout });
}

async function showMissions(userId) {
  const data = await getDailyMissions(userId, MISSION_CATALOG);
  const progress = data.progress || {};
  const missions = data.missions || [];
  const completed = missions.filter(m => (Number(progress[m.id]) || 0) >= m.goal);
  const lines = missions.map(m => {
    const value = Math.min(Number(progress[m.id]) || 0, m.goal);
    const amount = m.goal >= 300 ? `${Math.floor(value / 60)}m / ${Math.floor(m.goal / 60)}m` : `${value}/${m.goal}`;
    return `${value >= m.goal ? "✅" : "▫️"} **${m.name}**\n   ${amount} • ⛁ ${m.reward.toLocaleString("pt-BR")} AXC`;
  });
  const embed = new EmbedBuilder().setColor(0xC9A227).setTitle("🎯 Suas missões diárias")
    .setDescription(lines.join("\n\n"))
    .setFooter({ text: `Atualiza à meia-noite • ${completed.length}/3 concluídas` });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("mission:claim").setLabel("Resgatar recompensas").setEmoji("🎁")
      .setStyle(ButtonStyle.Success).setDisabled(completed.length === 0 || data.claimed)
  );
  return { embeds: [embed], components: [row] };
}


const voiceSessions = new Map();

client.on("voiceStateUpdate", (_oldState, newState) => {
  const userId = newState.id;
  if (!newState.channelId) {
    voiceSessions.delete(userId);
    return;
  }
  voiceSessions.set(userId, {
    guildId: newState.guild.id,
    channelId: newState.channelId,
    selfMute: newState.selfMute,
    serverMute: newState.serverMute,
    lastAt: Date.now()
  });
});

setInterval(async () => {
  const now = Date.now();
  for (const [userId, session] of voiceSessions) {
    const guild = client.guilds.cache.get(session.guildId);
    const channel = guild?.channels.cache.get(session.channelId);
    if (!channel || !channel.members?.has(userId)) {
      voiceSessions.delete(userId);
      continue;
    }
    const seconds = Math.max(0, Math.min(30, Math.floor((now - session.lastAt) / 1000)));
    session.lastAt = now;
    if (!seconds) continue;
    const others = channel.members.size - 1;
    try {
      await Promise.all([
        addMissionProgress(userId, "voice5", seconds),
        addMissionProgress(userId, "voice15", seconds),
        addMissionProgress(userId, "voice30", seconds),
        addMissionProgress(userId, "voice60", seconds),
        ...(others >= 1 ? [
          addMissionProgress(userId, "with5", seconds),
          addMissionProgress(userId, "with10", seconds)
        ] : []),
        ...(channel.members.size >= 2 ? [
          addMissionProgress(userId, "group15", seconds),
          addMissionProgress(userId, "group30", seconds),
          addMissionProgress(userId, "group60", seconds)
        ] : []),
        ...(!session.selfMute && !session.serverMute ? [addMissionProgress(userId, "mic20", seconds)] : [])
      ]);
    } catch (error) {
      console.error("Erro ao atualizar progresso de call:", error);
    }
  }
}, 30000);

client.on("messageReactionAdd", async (reaction, user) => {
  try {
    if (user.bot) return;
    if (reaction.partial) await reaction.fetch();
    if (reaction.message.partial) await reaction.message.fetch();
    if (!reaction.message.guild || reaction.message.author?.id === user.id) return;
    await addMissionProgress(user.id, "react5", 1);
    await addMissionProgress(reaction.message.author.id, "received3", 1);
  } catch (error) {
    console.error("Erro ao registrar reação de missão:", error);
  }
});

const PANEL_CHANNEL_ID = "1583151776872538142";
const WELCOME_CHANNEL_ID = "1583151760564949102";
const GAME_URL = "https://www.roblox.com/share?code=e3a64bdfa791b748b90660829237c7f7&type=ExperienceDetails&stamp=1797647643733";
const GROUP_URL = "https://www.roblox.com/share/g/98950517";
const SUPPORT_CHANNEL_ID = "1583151792911286312";
const INFO_CHANNEL_ID = "1583151784858484786";
const PINGS_CHANNEL_ID = "1583151768504631497";
const SITE_URL = "https://okingudo.github.io/EB-do-Axel/";
const RULES_URL = "https://drive.google.com/file/d/1DJrbY4r69FwiB68UOElM1vPg2VoLK2Nz/view?usp=drivesdk";

function createWelcomePayload(member) {
  const embed = new EmbedBuilder()
    .setColor(0xC9A227)
    .setTitle("🟢 BEM-VINDO, RECRUTA!")
    .setDescription(
      `Sua entrada foi registrada, <@${member.id}>!\n\n` +
      "**Sua jornada no EB do Axel começa agora.**\n" +
      "Prepare-se para fazer parte do nosso Exército!\n\n" +
      "🪖 **Quer se alistar?**\n" +
      "Entre no jogo e fique na fila de recrutamento. Um **Terceiro Sargento ou superior** irá até você.\n\n" +
      "🚪 **Verifique sua conta**\n" +
      "Vincule seu Roblox e receba automaticamente seus cargos no Discord.\n\n" +
      "🛡️ **Precisa de ajuda?**\n" +
      "Nosso suporte está disponível para ajudar em cada etapa."
    )
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setFooter({ text: "EB DO AXEL • Disciplina • Respeito • União" })
    .setTimestamp();


  const mainRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel("Jogar").setEmoji("🎮").setStyle(ButtonStyle.Link).setURL(GAME_URL),
    new ButtonBuilder().setLabel("Verificar").setEmoji("🛡️").setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/1567554819323994193/${PANEL_CHANNEL_ID}`),
    new ButtonBuilder().setLabel("Suporte").setEmoji("🛟").setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/1567554819323994193/${SUPPORT_CHANNEL_ID}`)
  );
  const extraRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel("Grupo").setEmoji("👥").setStyle(ButtonStyle.Link).setURL(GROUP_URL),
    new ButtonBuilder().setLabel("Informações").setEmoji("ℹ️").setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/1567554819323994193/${INFO_CHANNEL_ID}`),
    new ButtonBuilder().setLabel("Pings").setEmoji("🔔").setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/1567554819323994193/${PINGS_CHANNEL_ID}`)
  );

  if (process.env.WELCOME_BANNER_URL) embed.setImage(process.env.WELCOME_BANNER_URL);
  return { content: `Bem-vindo(a) ao quartel, <@${member.id}>!`, embeds: [embed], components: [mainRow, extraRow] };
}

async function sendWelcomeMessage(member) {
  const channel = WELCOME_CHANNEL_ID
    ? await member.guild.channels.fetch(WELCOME_CHANNEL_ID).catch(() => null)
    : member.guild.channels.cache.find(ch => ch.isTextBased() && ch.name.toLowerCase() === "portaria");
  if (!channel?.isTextBased()) {
    console.error("Canal de boas-vindas não encontrado. Configure WELCOME_CHANNEL_ID no Render ou crie um canal chamado #portaria.");
    return;
  }
  await channel.send(createWelcomePayload(member));
}

function createPanelPayload() {
  const embed = new EmbedBuilder()
    .setColor(0xC9A227)
    .setTitle("🛡️ Sentinela do Axel")
    .setDescription(
      "Bem-vindo ao posto de verificação do **EB do Axel**. Clique no botão abaixo para vincular sua conta Roblox. Seus cargos serão sincronizados automaticamente após a verificação."
    )
    .setFooter({ text: "Disciplina • Respeito • União" });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("sentinela:verificar")
      .setLabel("Verificar")
      .setEmoji("🛡️")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("sentinela:atualizar")
      .setLabel("Atualizar patente")
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Primary),
  );

  return { embeds: [embed], components: [row] };
}

async function publishOrUpdatePanel() {
  const channel = await client.channels.fetch(PANEL_CHANNEL_ID);
  if (!channel?.isTextBased() || !channel.messages) {
    throw new Error("O canal configurado para o painel não é um canal de texto acessível.");
  }

  const messages = await channel.messages.fetch({ limit: 100 });
  const existing = messages.find((message) =>
    message.author.id === client.user.id &&
    message.embeds.some((embed) => embed.title === "🛡️ Sentinela do Axel")
  );

  if (existing) {
    await existing.edit(createPanelPayload());
    console.log("Painel permanente atualizado.");
  } else {
    await channel.send(createPanelPayload());
    console.log("Painel permanente publicado.");
  }
}

async function publishOrUpdateInfoPanel() {
  const channel = await client.channels.fetch(INFO_CHANNEL_ID);
  if (!channel?.isTextBased() || !channel.messages) {
    throw new Error("O canal de informações não é um canal de texto acessível.");
  }

  const embed = new EmbedBuilder()
    .setColor(0xC9A227)
    .setTitle("📂 Informações do Exército")
    .setDescription(
      "Tudo o que você precisa para servir no **EB do Axel** está aqui.\n" +
      "Acesse o site, entre no jogo, conheça nosso grupo e leia as regras com atenção."
    )
    .setFooter({ text: "EB DO AXEL • Disciplina • Respeito • União" });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel("Site do Jogo").setEmoji("🌐").setStyle(ButtonStyle.Link).setURL(SITE_URL),
    new ButtonBuilder().setLabel("Jogo").setEmoji("🎮").setStyle(ButtonStyle.Link).setURL(GAME_URL),
    new ButtonBuilder().setLabel("Grupo do Roblox").setEmoji("👥").setStyle(ButtonStyle.Link).setURL(GROUP_URL),
    new ButtonBuilder().setLabel("Regras").setEmoji("⚖️").setStyle(ButtonStyle.Link).setURL(RULES_URL)
  );

  const messages = await channel.messages.fetch({ limit: 100 });
  const existing = messages.find(message =>
    message.author.id === client.user.id &&
    message.embeds.some(embed => embed.title === "📂 Informações do Exército")
  );

  if (existing) {
    await existing.edit({ embeds: [embed], components: [row] });
    console.log("Painel de informações atualizado.");
  } else {
    await channel.send({ embeds: [embed], components: [row] });
    console.log("Painel de informações publicado.");
  }
}

async function clearRecentMessages(channel, amount, beforeMessageId = null, targetUserId = null) {
  const selected = [];
  let before = beforeMessageId;
  while (selected.length < amount) {
    const batch = await channel.messages.fetch({
      limit: 100,
      ...(before ? { before } : {})
    });
    if (batch.size === 0) break;
    const messages = [...batch.values()];
    selected.push(...messages.filter(message => !targetUserId || message.author.id === targetUserId)
      .slice(0, amount - selected.length));
    before = batch.last().id;
  }
  const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const recent = selected.filter(message => message.createdTimestamp > cutoff);
  let deleted = 0;
  for (let i = 0; i < recent.length; i += 100) {
    const result = await channel.bulkDelete(recent.slice(i, i + 100), true);
    deleted += result.size;
  }
  return { deleted, skipped: selected.length - deleted };
}

client.on("guildMemberAdd", async (member) => {
  try {
    await sendWelcomeMessage(member);
  } catch (error) {
    console.error("Erro ao enviar boas-vindas:", error);
  }
});

client.once("clientReady", async () => {
  console.log(`Sentinela iniciado como ${client.user.tag}`);
  try {
    await publishOrUpdatePanel();
    await publishOrUpdateInfoPanel();
  } catch (error) {
    console.error("Erro ao publicar/atualizar os painéis permanentes:", error);
  }
});

client.on("messageCreate", async (message) => {
  if (message.author.bot || !message.guild) return;
  if (!message.content.startsWith(".")) {
    await addMissionProgress(message.author.id, "messages20", 1);
    return;
  }

  if (message.author.bot || !message.guild || !message.content.startsWith(".")) return;

  const [command] = message.content.trim().split(/\s+/);
  await addMissionProgress(message.author.id, "commands3", 1);
  if ([".missao", ".missões", ".missoes"].includes(command.toLowerCase())) {
    try {
      const panelMessage = await message.reply(await showMissions(message.author.id));
      startMissionAutoUpdate(message.author.id, payload => panelMessage.edit(payload));
      return panelMessage;
    } catch (error) {
      console.error("Erro em .missao:", error);
      return message.reply("❌ Não consegui carregar suas missões agora.");
    }
  }

  if (command.toLowerCase() === ".setaxc") {
    if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return message.reply("❌ Apenas administradores podem usar este comando.");
    const args = message.content.trim().split(/\s+/);
    const target = message.mentions.users.first();
    const action = args[2]?.toLowerCase();
    const amount = Number(args[3]);
    if (!target || target.bot || !["add", "remover"].includes(action) || !Number.isSafeInteger(amount) || amount < 1) {
      return message.reply("❌ Use `.setaxc @usuário adicionar|remover quantidade`.");
    }
    try {
      const balance = action === "add"
        ? await addEconomyBalance(target.id, amount)
        : await removeEconomyBalance(target.id, amount);
      const verb = action === "add" ? "adicionados" : "removidos";
      return message.reply(`✅ Foram ${verb} **⛁ ${amount.toLocaleString("pt-BR")} AXC** da carteira de <@${target.id}>.\n💰 Saldo atual: **${balance.toLocaleString("pt-BR")} AXC**`);
    } catch(error) {
      console.error("Erro em .setaxc:", error);
      return message.reply(error.message === "Saldo insuficiente para remover essa quantidade."
        ? "❌ O usuário não possui AXC suficiente para essa remoção."
        : "❌ Não consegui atualizar os AXC agora.");
    }
  }

  if (command.toLowerCase() === ".saldo") {
    try {
      const balance = await getEconomyBalance(message.author.id);
      return message.reply(`💰 **Carteira de ${message.author.username}**\n\n⛁ **${balance.toLocaleString("pt-BR")} AXC**`);
    } catch (error) {
      console.error("Erro no comando .saldo:", error);
      return message.reply("❌ Não consegui consultar seu saldo agora.");
    }
  }

  if (command.toLowerCase() === ".cdp") {
    const apiKey = process.env.CDP_BOT_API_KEY;
    if (!apiKey) return message.reply("⚙️ A consulta de CDP não está configurada no bot.");

    try {
      const nick = await getLinkedAccount(message.author.id);
      if (!nick) return message.reply("❌ Você ainda não vinculou sua conta Roblox. Use **/verificar** primeiro.");

      const response = await fetch(
        `https://eb-do-axel-api.onrender.com/api/cdp/consulta?nick=${encodeURIComponent(nick)}`,
        { headers: { Authorization: `Bearer ${apiKey}` } }
      );
      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.sucesso) {
        const messages = {
          400: "Nickname inválido.",
          401: "A chave de acesso da consulta não foi aceita. Confira as variáveis no Render.",
          404: "Jogador não encontrado no Roblox.",
          502: "O Roblox não respondeu à consulta."
        };
        return message.reply(messages[response.status] || "❌ Não foi possível consultar a CDP agora.");
      }

      let result;
      if (!data.emCdp) {
        result = `✅ **${data.jogador}** não está cumprindo CDP no momento.`;
      } else {
        const end = new Date(data.fim);
        const remainingMs = Math.max(0, end.getTime() - Date.now());
        const totalMinutes = Math.ceil(remainingMs / 60000);
        const days = Math.floor(totalMinutes / 1440);
        const hours = Math.floor((totalMinutes % 1440) / 60);
        const minutes = totalMinutes % 60;
        const remaining = [
          days ? `${days}d` : null,
          hours ? `${hours}h` : null,
          minutes ? `${minutes}min` : null
        ].filter(Boolean).join(" ") || "menos de 1min";
        result = `⛔ **${data.jogador} está cumprindo CDP.**\n🕒 Término: <t:${Math.floor(end.getTime() / 1000)}:F>\n⏳ Tempo restante: **${remaining}**`;
      }

      await message.author.send(result);
      return message.reply("📩 Enviei sua consulta de CDP na sua mensagem privada.");
    } catch (error) {
      console.error("Erro no comando .cdp:", error);
      return message.reply("❌ Não consegui consultar a CDP. Confira se suas mensagens privadas estão abertas e tente novamente.");
    }
  }

  if (command.toLowerCase() === ".transferir") {
    const args=message.content.trim().split(/\s+/);
    const target=message.mentions.users.first();
    const nums=args.slice(1).filter(x=>/^\d+$/.test(x)).map(Number);
    if(!target||target.bot||!nums.length) return message.reply("❌ Use `.transferir @usuário valor [expiração]`.");
    const amount=nums[0], expires=nums[1]??5;
    try {
      const t=await createTransfer(message.author.id,target.id,amount,expires);
      const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`transfer:accept:${t.id}`).setLabel("Aceitar transferência").setStyle(ButtonStyle.Success));
      return message.reply({content:`💸 <@${message.author.id}> propôs transferir **⛁ ${amount.toLocaleString("pt-BR")} AXC** para <@${target.id}>. Os dois precisam aceitar. Expira em ${expires} minuto(s); nenhum saldo é descontado antes das duas confirmações.`,components:[row]});
    } catch(e){return message.reply("❌ "+e.message);}
  }

  if (command.toLowerCase() === ".daily") {
    try {
      const result = await claimDaily(message.author.id);
      if (result.claimed) {
        return message.reply(`🎁 Você recebeu **⛁ ${result.reward.toLocaleString("pt-BR")} AXC**!
💰 Saldo atual: **${result.balance.toLocaleString("pt-BR")} AXC**`);
      }
      const hours = Math.floor(result.remainingMs / 3600000);
      const minutes = Math.ceil((result.remainingMs % 3600000) / 60000);
      return message.reply(`⏳ Você já resgatou seu daily! Volte em **${hours}h ${minutes}min**.`);
    } catch (error) {
      console.error("Erro no comando .daily:", error);
      return message.reply("❌ Não consegui entregar sua recompensa agora.");
    }
  }

  if (command.toLowerCase() === ".limpar") {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      return message.reply("❌ Você precisa da permissão **Gerenciar mensagens** para usar este comando.");
    }
    const args = message.content.trim().split(/\s+/);
    const amount = Number(args[1]);
    const targetUser = message.mentions.users.first() || null;
    if (!Number.isInteger(amount) || amount < 1 || amount > 1000 || (args.length > 2 && !targetUser)) {
      return message.reply("❌ Use `.limpar quantidade @usuário` ou `.limpar quantidade`. A quantidade deve ser entre **1 e 1000**.");
    }
    try {
      const result = await clearRecentMessages(message.channel, amount, message.id, targetUser?.id || null);
      return message.reply(`🧹 **Limpeza concluída!** ${result.deleted} mensagem(ns) apagada(s).${result.skipped ? ` ${result.skipped} antiga(s) não puderam ser apagadas (mais de 14 dias).` : ""}`);
    } catch (error) {
      console.error("Erro no comando .limpar:", error);
      return message.reply("❌ Não consegui limpar as mensagens. Confira minhas permissões **Gerenciar mensagens** e **Ler histórico de mensagens**.");
    }
  }

  if (command.toLowerCase() === ".hide" || command.toLowerCase() === ".unhide") {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
      return message.reply("❌ Você precisa da permissão **Gerenciar canais** para usar este comando.");
    }
    if (!message.channel.permissionOverwrites) {
      return message.reply("❌ Não é possível alterar a visibilidade deste tipo de canal.");
    }

    const hiding = command.toLowerCase() === ".hide";
    const limitRole = message.mentions.roles.first();
    const hasExtraArgument = message.content.trim().split(/\s+/).length > 1;
    if (hiding && hasExtraArgument && !limitRole) {
      return message.reply("❌ Não encontrei esse cargo. Use `.hide @cargo` ou apenas `.hide`.");
    }

    try {
      await message.channel.permissionOverwrites.edit(
        message.guild.roles.everyone,
        { ViewChannel: hiding ? false : null }
      );

      // Keep the bot able to read the channel and process .unhide later.
      if (hiding) {
        await message.channel.permissionOverwrites.edit(client.user.id, {
          ViewChannel: true,
          SendMessages: true
        });
      }

      if (hiding && limitRole) {
        const higherRoles = message.guild.roles.cache.filter(
          role => role.id !== message.guild.id && role.position > limitRole.position
        );
        for (const [, role] of higherRoles) {
          await message.channel.permissionOverwrites.edit(role, { ViewChannel: true });
        }
        return message.reply(
          `Canal ocultado até **${limitRole.name}**! Cargos acima dele ainda podem visualizar.`
        );
      }

      if (!hiding) {
        await message.channel.permissionOverwrites.delete(client.user.id).catch(() => {});
      }

      return message.reply(
        hiding
          ? "Canal ocultado para todos!"
          : "Canal visível novamente!"
      );
    } catch (error) {
      console.error(`Erro no comando ${command}:`, error);
      return message.reply("❌ Não consegui alterar a visibilidade deste canal. Confira se tenho **Gerenciar canais**.");
    }
  }

  if (command.toLowerCase() === ".lock" || command.toLowerCase() === ".unlock") {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
      return message.reply("❌ Você precisa da permissão **Gerenciar canais** para usar este comando.");
    }

    if (!message.channel.permissionOverwrites) {
      return message.reply("❌ Não é possível bloquear este tipo de canal.");
    }

    const locking = command.toLowerCase() === ".lock";
    const limitRole = message.mentions.roles.first();

    if (locking && message.content.trim().split(/\s+/).length > 1 && !limitRole) {
      return message.reply("❌ Não encontrei esse cargo. Use `.lock @cargo` ou apenas `.lock`.");
    }

    try {
      await message.channel.permissionOverwrites.edit(
        message.guild.roles.everyone,
        { SendMessages: locking ? false : null }
      );

      if (locking && limitRole) {
        const higherRoles = message.guild.roles.cache.filter(
          role => role.id !== message.guild.id && role.position > limitRole.position
        );

        for (const [, role] of higherRoles) {
          await message.channel.permissionOverwrites.edit(role, { SendMessages: true });
        }

        return message.reply(
          `🔒 Canal bloqueado até o cargo **${limitRole.name}**! Cargos acima dele podem continuar escrevendo.`
        );
      }

      return message.reply(
        locking
          ? "🔒 Canal bloqueado para todos!"
          : "🔓 Canal desbloqueado! A permissão de enviar mensagens voltou ao padrão do servidor."
      );
    } catch (error) {
      console.error(`Erro no comando ${command}:`, error);
      return message.reply("❌ Não consegui alterar as permissões deste canal. Confira se tenho **Gerenciar canais**.");
    }
  }

  if (command.toLowerCase() === ".ship") {
    const mentionedUsers = [...message.mentions.users.values()];
    if (mentionedUsers.length < 1) {
      return message.reply("💘 Marque alguém para usar o ship. Exemplo: `.ship @usuário`");
    }

    const first = mentionedUsers[0];
    const second = mentionedUsers[1] || message.author;
    if (first.id === client.user.id || second.id === client.user.id) {
      return message.reply("👀 Opa! Temos um novo casal na área?\nEu prefiro ficar solteiro, não estou preparado para um relacionamento agora.");
    }
    const pairKey = [first.id, second.id].sort().join(":");
    const hash = createHash("sha256").update(pairKey).digest();
    const percentage = hash.readUInt32BE(0) % 101;
    const filled = Math.round(percentage / 10);
    const bar = "💗".repeat(filled) + "🖤".repeat(10 - filled);
    let verdict;

    if (first.id === second.id) {
      verdict = "Amor-próprio em primeiro lugar. KKKKK 💅";
    } else if (percentage >= 90) {
      verdict = "Casal feito sob medida! Já pode escolher a data do casamento. 💍";
    } else if (percentage >= 70) {
      verdict = "Tem química aí! 👀";
    } else if (percentage >= 40) {
      verdict = "Talvez role alguma coisa... 🤔";
    } else if (percentage >= 20) {
      verdict = "A amizade tem futuro. O romance, nem tanto. 😅";
    } else {
      verdict = "Vish... melhor deixar só na amizade. 💀";
    }

    const embed = new EmbedBuilder()
      .setColor(0xF48FB1)
      .setTitle("💘 Calculadora de Ship")
      .setDescription(`**${first.username}** + **${second.username}**\n\n${bar}\n**Compatibilidade: ${percentage}%**\n\n${verdict}`);

    return message.reply({ embeds: [embed] });
  }

  if (command.toLowerCase() === ".abraçar" || command.toLowerCase() === ".abracar") {
    const target = message.mentions.users.first();
    if (!target) {
      return message.reply("🫂 Marque alguém para abraçar. Exemplo: `.abraçar @usuário`");
    }
    if (target.id === message.author.id) {
      return message.reply("KKKK, abraço em si mesmo? Marque outra pessoa. 💀");
    }

    try {
      const response = await fetch("https://nekos.best/api/v2/hug", {
        headers: { "User-Agent": "SentinelaDoAxel (https://github.com/okingudo/Sentinela-do-axel)" }
      });
      if (!response.ok) throw new Error(`NEKOSBEST respondeu com status ${response.status}`);
      const data = await response.json();
      const imageUrl = data.results?.[0]?.url;
      const animeName = data.results?.[0]?.anime_name;
      if (!imageUrl) throw new Error("A API não retornou uma imagem.");

      const button = new ButtonBuilder()
        .setCustomId(`hug:reply:${message.author.id}:${target.id}:1:${Date.now()}`)
        .setLabel("Retribuir abraço")
        .setEmoji("🫂")
        .setStyle(ButtonStyle.Primary);
      const sourceButton = new ButtonBuilder()
        .setCustomId(`anime:source:${encodeURIComponent(animeName || "")}`)
        .setLabel("Fonte da imagem")
        .setEmoji("📺")
        .setStyle(ButtonStyle.Secondary);
      const row = new ActionRowBuilder().addComponents(button, sourceButton);
      const embed = new EmbedBuilder()
        .setColor(0x90CAF9)
        .setDescription(`🫂 **${message.author}** deu um abraço em **${target}**`)
        .setImage(imageUrl)
        .setFooter({ text: "O abraço pode ser retribuído por até 5 minutos." });

      return message.reply({ embeds: [embed], components: [row] });
    } catch (error) {
      console.error("Erro no comando .abraçar:", error);
      return message.reply("❌ Não consegui carregar uma imagem de abraço agora. Tente novamente daqui a pouco.");
    }
  }

  if (command.toLowerCase() === ".bofetada") {
    const target = message.mentions.users.first();
    if (!target) return message.reply("👋 Marque alguém para dar uma bofetada. Exemplo: `.bofetada @usuário`");
    if (target.id === message.author.id) return message.reply("KKKK, vai dar bofetada em si mesmo? 💀");
    if (target.bot && target.id === client.user.id) return message.reply("No Sentinela não, pô. 😭");

    try {
      const response = await fetch("https://nekos.best/api/v2/slap", {
        headers: { "User-Agent": "SentinelaDoAxel (https://github.com/okingudo/Sentinela-do-axel)" }
      });
      if (!response.ok) throw new Error(`NEKOSBEST respondeu com status ${response.status}`);
      const data = await response.json();
      const imageUrl = data.results?.[0]?.url;
      const animeName = data.results?.[0]?.anime_name;
      if (!imageUrl) throw new Error("A API não retornou uma imagem.");

      const button = new ButtonBuilder()
        .setCustomId(`slap:reply:${message.author.id}:${target.id}:1:${Date.now()}`)
        .setLabel("Retribuir bofetada").setEmoji("👋").setStyle(ButtonStyle.Primary);
      const sourceButton = new ButtonBuilder()
        .setCustomId(`anime:source:${encodeURIComponent(animeName || "")}`)
        .setLabel("Fonte da imagem").setEmoji("📺").setStyle(ButtonStyle.Secondary);
      const row = new ActionRowBuilder().addComponents(button, sourceButton);
      const embed = new EmbedBuilder().setColor(0xE57373)
        .setDescription(`👋 **${message.author}** deu uma bofetada em **${target}**!`)
        .setImage(imageUrl).setFooter({ text: "A bofetada pode ser retribuída por até 5 minutos." });
      return message.reply({ embeds: [embed], components: [row] });
    } catch (error) {
      console.error("Erro no comando .bofetada:", error);
      return message.reply("❌ Não consegui carregar uma imagem de bofetada agora. Tente novamente daqui a pouco.");
    }
  }

  if (command.toLowerCase() !== ".beijar") return;

  const target = message.mentions.users.first();
  if (!target) {
    return message.reply("💋 Marque alguém usando a menção do Discord. Exemplo: `.beijar @usuário`");
  }
  if (target.id === message.author.id) {
    return message.reply("KKKK, beijo em si mesmo? Marque outra pessoa. 💀");
  }
  if (target.id === client.user.id) {
    return message.reply("Eita! 😳 Estão tentando conquistar o Sentinela?\nCalma aí, eu prefiro ser só seu amigo mesmo.");
  }

  try {
    const response = await fetch("https://nekos.best/api/v2/kiss", {
      headers: { "User-Agent": "SentinelaDoAxel (https://github.com/okingudo/Sentinela-do-axel)" }
    });
    if (!response.ok) throw new Error(`NEKOSBEST respondeu com status ${response.status}`);
    const data = await response.json();
    const imageUrl = data.results?.[0]?.url;
    const animeName = data.results?.[0]?.anime_name;
    if (!imageUrl) throw new Error("A API não retornou uma imagem.");

    const button = new ButtonBuilder()
      .setCustomId(`kiss:reply:${message.author.id}:${target.id}:1:${Date.now()}`)
      .setLabel("Retribuir beijo")
      .setEmoji("💋")
      .setStyle(ButtonStyle.Primary);
    const sourceButton = new ButtonBuilder()
      .setCustomId(`anime:source:${encodeURIComponent(animeName || "")}`)
      .setLabel("Fonte da imagem")
      .setEmoji("📺")
      .setStyle(ButtonStyle.Secondary);
    const row = new ActionRowBuilder().addComponents(button, sourceButton);

    const embed = new EmbedBuilder()
      .setColor(0xF48FB1)
      .setDescription(`💋 **${message.author}** deu um beijo em **${target}**!`)
      .setImage(imageUrl)
      .setFooter({ text: "O beijo pode ser retribuído por até 5 minutos." });

    await message.reply({ embeds: [embed], components: [row] });
  } catch (error) {
    console.error("Erro no comando .beijar:", error);
    await message.reply("❌ Não consegui carregar uma imagem agora. Tente novamente daqui a pouco.");
  }
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand() && interaction.commandName !== "missao") {
      await addMissionProgress(interaction.user.id, "commands3", 1);
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "missao") {
      await interaction.deferReply({ ephemeral: true });
      await interaction.editReply(await showMissions(interaction.user.id));
      startMissionAutoUpdate(interaction.user.id, payload => interaction.editReply(payload));
      return;
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "listar-cargos") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
        return interaction.reply({ content: "❌ Você precisa da permissão **Gerenciar cargos**.", ephemeral: true });
      }

      await interaction.deferReply({ ephemeral: true });
      const roles = [...interaction.guild.roles.cache.values()]
        .filter(role => role.id !== interaction.guild.id)
        .sort((a, b) => b.position - a.position);

      const lines = roles.map(role =>
        `**${role.name}**\nID: \`${role.id}\` • Posição: ${role.position}`
      );
      const chunks = [];
      let chunk = "**📋 Cargos do servidor**\n\n";
      for (const line of lines) {
        if ((chunk + line + "\n\n").length > 1800) {
          chunks.push(chunk);
          chunk = "";
        }
        chunk += line + "\n\n";
      }
      if (chunk.trim()) chunks.push(chunk);

      await interaction.editReply(chunks[0] || "Nenhum cargo encontrado.");
      for (const part of chunks.slice(1)) {
        await interaction.followUp({ content: part, ephemeral: true });
      }
      return;
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "setaxc") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return interaction.reply({content:"❌ Apenas administradores podem usar este comando.",ephemeral:true});
      await interaction.deferReply({ephemeral:true});
      const target=interaction.options.getUser("usuario",true);
      const action=interaction.options.getString("acao",true);
      const amount=interaction.options.getInteger("quantidade",true);
      if(target.bot) return interaction.editReply("❌ Não é possível alterar AXC de bots.");
      try {
        const balance=action==="add"
          ? await addEconomyBalance(target.id,amount)
          : await removeEconomyBalance(target.id,amount);
        const verb=action==="add"?"adicionados":"removidos";
        return interaction.editReply(`✅ Foram ${verb} **⛁ ${amount.toLocaleString("pt-BR")} AXC** da carteira de <@${target.id}>.\n💰 Saldo atual: **${balance.toLocaleString("pt-BR")} AXC**`);
      } catch(error) {
        console.error("Erro em /setaxc:",error);
        return interaction.editReply(error.message==="Saldo insuficiente para remover essa quantidade."
          ? "❌ O usuário não possui AXC suficiente para essa remoção."
          : "❌ Não consegui atualizar os AXC agora.");
      }
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "saldo") {
      await interaction.deferReply({ ephemeral: true });
      const balance = await getEconomyBalance(interaction.user.id);
      return interaction.editReply(`💰 **Sua carteira**\n\n⛁ **${balance.toLocaleString("pt-BR")} AXC**`);
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "cdp") {
      await interaction.deferReply({ ephemeral: true });
      const apiKey = process.env.CDP_BOT_API_KEY;
      if (!apiKey) {
        return interaction.editReply("⚙️ A consulta de CDP não está configurada no bot.");
      }

      const nick = await getLinkedAccount(interaction.user.id);
      if (!nick) {
        return interaction.editReply("❌ Você ainda não vinculou sua conta Roblox. Use **/verificar** primeiro.");
      }

      try {
        const response = await fetch(
          `https://eb-do-axel-api.onrender.com/api/cdp/consulta?nick=${encodeURIComponent(nick)}`,
          { headers: { Authorization: `Bearer ${apiKey}` } }
        );
        const data = await response.json().catch(() => ({}));

        if (!response.ok || !data.sucesso) {
          const messages = {
            400: "Nickname inválido.",
            401: "A chave de acesso da consulta não foi aceita. Confira as variáveis no Render.",
            404: "Jogador não encontrado no Roblox.",
            502: "O Roblox não respondeu à consulta."
          };
          return interaction.editReply(messages[response.status] || "❌ Não foi possível consultar a CDP agora.");
        }

        if (!data.emCdp) {
          return interaction.editReply(`✅ **${data.jogador}** não está cumprindo CDP no momento.`);
        }

        const end = new Date(data.fim);
        const remainingMs = Math.max(0, end.getTime() - Date.now());
        const totalMinutes = Math.ceil(remainingMs / 60000);
        const days = Math.floor(totalMinutes / 1440);
        const hours = Math.floor((totalMinutes % 1440) / 60);
        const minutes = totalMinutes % 60;
        const remaining = [
          days ? `${days}d` : null,
          hours ? `${hours}h` : null,
          minutes ? `${minutes}min` : null
        ].filter(Boolean).join(" ") || "menos de 1min";

        return interaction.editReply(
          `⛔ **${data.jogador} está cumprindo CDP.**\n🕒 Término: <t:${Math.floor(end.getTime() / 1000)}:F>\n⏳ Tempo restante: **${remaining}**`
        );
      } catch (error) {
        console.error("Erro em /cdp:", error);
        return interaction.editReply("❌ Não consegui consultar a CDP agora. Tente novamente mais tarde.");
      }
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "transferir") {
      await interaction.deferReply();
      const target=interaction.options.getUser("usuario",true), amount=interaction.options.getInteger("valor",true), expires=interaction.options.getInteger("expiracao")??5;
      if(target.bot) return interaction.editReply("❌ Não é possível transferir para bots.");
      try {
        const t=await createTransfer(interaction.user.id,target.id,amount,expires);
        const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`transfer:accept:${t.id}`).setLabel("Aceitar transferência").setStyle(ButtonStyle.Success));
        return interaction.editReply({content:`💸 <@${interaction.user.id}> propôs transferir **⛁ ${amount.toLocaleString("pt-BR")} AXC** para <@${target.id}>. Os dois precisam aceitar. Expira em ${expires} minuto(s); nenhum saldo é descontado antes das duas confirmações.`,components:[row]});
      } catch(e){return interaction.editReply("❌ "+e.message);}
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "daily") {
      await interaction.deferReply();
      const result = await claimDaily(interaction.user.id);
      if (result.claimed) {
        return interaction.editReply(`🎁 Você recebeu **⛁ ${result.reward.toLocaleString("pt-BR")} AXC**!
💰 Saldo atual: **${result.balance.toLocaleString("pt-BR")} AXC**`);
      }
      const hours = Math.floor(result.remainingMs / 3600000);
      const minutes = Math.ceil((result.remainingMs % 3600000) / 60000);
      return interaction.editReply(`⏳ Você já resgatou seu daily! Volte em **${hours}h ${minutes}min**.`);
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "limpar") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
        return interaction.reply({ content: "❌ Você precisa da permissão **Gerenciar mensagens**.", ephemeral: true });
      }
      await interaction.deferReply({ ephemeral: true });
      try {
        const amount = interaction.options.getInteger("quantidade", true);
        const targetUser = interaction.options.getUser("usuario");
        const result = await clearRecentMessages(interaction.channel, amount, null, targetUser?.id || null);
        return interaction.editReply(`🧹 **Limpeza concluída!** ${result.deleted} mensagem(ns) apagada(s).${result.skipped ? ` ${result.skipped} antiga(s) não puderam ser apagadas (mais de 14 dias).` : ""}`);
      } catch (error) {
        console.error("Erro no comando /limpar:", error);
        return interaction.editReply("❌ Não consegui limpar as mensagens. Confira minhas permissões **Gerenciar mensagens** e **Ler histórico de mensagens**.");
      }
    }

    if (interaction.isChatInputCommand() && ["hide", "unhide"].includes(interaction.commandName)) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.editReply({ content: "❌ Você precisa da permissão **Gerenciar canais**.", ephemeral: true });
      }

      await interaction.deferReply();

      const hiding = interaction.commandName === "hide";
      const limitRole = interaction.options.getRole("cargo");
      await interaction.channel.permissionOverwrites.edit(
        interaction.guild.roles.everyone,
        { ViewChannel: hiding ? false : null }
      );

      // Keep the bot able to process /unhide while the channel is hidden.
      if (hiding) {
        await interaction.channel.permissionOverwrites.edit(interaction.client.user.id, {
          ViewChannel: true,
          SendMessages: true
        });
      }

      if (hiding && limitRole) {
        const higherRoles = interaction.guild.roles.cache.filter(
          role => role.id !== interaction.guild.id && role.position > limitRole.position
        );
        for (const [, role] of higherRoles) {
          await interaction.channel.permissionOverwrites.edit(role, { ViewChannel: true });
        }
        return interaction.editReply({
          content: `Canal ocultado até **${limitRole.name}**! Cargos acima dele ainda podem visualizar.`
        });
      }

      if (!hiding) {
        await interaction.channel.permissionOverwrites.delete(interaction.client.user.id).catch(() => {});
      }

      return interaction.editReply({
        content: hiding ? "Canal ocultado para todos!" : "Canal visível novamente!"
      });
    }

    if (interaction.isChatInputCommand() && ["lock", "unlock"].includes(interaction.commandName)) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({ content: "❌ Você precisa da permissão **Gerenciar canais**.", ephemeral: true });
      }

      const locking = interaction.commandName === "lock";
      const limitRole = interaction.options.getRole("cargo");
      await interaction.channel.permissionOverwrites.edit(
        interaction.guild.roles.everyone,
        { SendMessages: locking ? false : null }
      );

      if (locking && limitRole) {
        const higherRoles = interaction.guild.roles.cache.filter(
          role => role.id !== interaction.guild.id && role.position > limitRole.position
        );
        for (const [, role] of higherRoles) {
          await interaction.channel.permissionOverwrites.edit(role, { SendMessages: true });
        }
        return interaction.reply({
          content: `🔒 Canal bloqueado até **${limitRole.name}**! Cargos acima dele podem continuar escrevendo.`
        });
      }

      return interaction.reply({
        content: locking ? "🔒 Canal bloqueado para todos!" : "🔓 Canal desbloqueado!"
      });
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "ship") {
      const first = interaction.options.getUser("usuario1", true);
      const second = interaction.options.getUser("usuario2") || interaction.user;
      if (first.id === interaction.client.user.id || second.id === interaction.client.user.id) {
        return interaction.reply({ content: "👀 Opa! Temos um novo casal na área?\nEu prefiro ficar solteiro, não estou preparado para um relacionamento agora." });
      }
      const pairKey = [first.id, second.id].sort().join(":");
      const hash = createHash("sha256").update(pairKey).digest();
      const percentage = hash.readUInt32BE(0) % 101;
      const filled = Math.round(percentage / 10);
      const bar = "💗".repeat(filled) + "🖤".repeat(10 - filled);
      let verdict;

      if (first.id === second.id) {
        verdict = "Amor-próprio em primeiro lugar. KKKKK 💅";
      } else if (percentage >= 90) {
        verdict = "Casal feito sob medida! Já pode escolher a data do casamento. 💍";
      } else if (percentage >= 70) {
        verdict = "Tem química aí! 👀";
      } else if (percentage >= 40) {
        verdict = "Talvez role alguma coisa... 🤔";
      } else if (percentage >= 20) {
        verdict = "A amizade tem futuro. O romance, nem tanto. 😅";
      } else {
        verdict = "Vish... melhor deixar só na amizade. 💀";
      }

      const embed = new EmbedBuilder()
        .setColor(0xF48FB1)
        .setTitle("💘 Calculadora de Ship")
        .setDescription(`**${first.username}** + **${second.username}**\n\n${bar}\n**Compatibilidade: ${percentage}%**\n\n${verdict}`)

      return interaction.reply({ embeds: [embed] });
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "abraçar") {
      const target = interaction.options.getUser("usuario", true);
      if (target.id === interaction.user.id) {
        return interaction.reply({ content: "KKKK, abraço em si mesmo? Marque outra pessoa. 💀", ephemeral: true });
      }

      await interaction.deferReply();
      const response = await fetch("https://nekos.best/api/v2/hug", {
        headers: { "User-Agent": "SentinelaDoAxel (https://github.com/okingudo/Sentinela-do-axel)" }
      });
      if (!response.ok) throw new Error(`NEKOSBEST respondeu com status ${response.status}`);
      const data = await response.json();
      const imageUrl = data.results?.[0]?.url;
      const animeName = data.results?.[0]?.anime_name;
      if (!imageUrl) throw new Error("A API não retornou uma imagem.");

      const button = new ButtonBuilder()
        .setCustomId(`hug:reply:${interaction.user.id}:${target.id}:1:${Date.now()}`)
        .setLabel("Retribuir abraço")
        .setEmoji("🫂")
        .setStyle(ButtonStyle.Primary);
      const sourceButton = new ButtonBuilder().setCustomId(`anime:source:${encodeURIComponent(animeName || "")}`).setLabel("Fonte da imagem").setEmoji("📺").setStyle(ButtonStyle.Secondary);
      const row = new ActionRowBuilder().addComponents(button, sourceButton);
      const embed = new EmbedBuilder()
        .setColor(0x90CAF9)
        .setDescription(`🫂 **${interaction.user}** deu um abraço em **${target}**`)
        .setImage(imageUrl)
        .setFooter({ text: "O abraço pode ser retribuído por até 5 minutos." });

      return interaction.editReply({ embeds: [embed], components: [row] });
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "beijar") {
      const target = interaction.options.getUser("usuario", true);
      if (target.id === interaction.user.id) {
        return interaction.reply({ content: "KKKK, beijo em si mesmo? Marque outra pessoa. 💀", ephemeral: true });
      }
      if (target.id === interaction.client.user.id) {
        return interaction.reply({ content: "Eita! 😳 Estão tentando conquistar o Sentinela?\nCalma aí, eu prefiro ser só seu amigo mesmo." });
      }

      await interaction.deferReply();
      const response = await fetch("https://nekos.best/api/v2/kiss", {
        headers: { "User-Agent": "SentinelaDoAxel (https://github.com/okingudo/Sentinela-do-axel)" }
      });
      if (!response.ok) throw new Error(`NEKOSBEST respondeu com status ${response.status}`);
      const data = await response.json();
      const imageUrl = data.results?.[0]?.url;
      const animeName = data.results?.[0]?.anime_name;
      if (!imageUrl) throw new Error("A API não retornou uma imagem.");

      const button = new ButtonBuilder()
        .setCustomId(`kiss:reply:${interaction.user.id}:${target.id}:1:${Date.now()}`)
        .setLabel("Retribuir beijo")
        .setEmoji("💋")
        .setStyle(ButtonStyle.Primary);
      const sourceButton = new ButtonBuilder().setCustomId(`anime:source:${encodeURIComponent(animeName || "")}`).setLabel("Fonte da imagem").setEmoji("📺").setStyle(ButtonStyle.Secondary);
      const row = new ActionRowBuilder().addComponents(button, sourceButton);
      const embed = new EmbedBuilder()
        .setColor(0xF48FB1)
        .setDescription(`💋 **${interaction.user}** deu um beijo em **${target}**!`)
        .setImage(imageUrl)
        .setFooter({ text: "O beijo pode ser retribuído por até 5 minutos." });

      return interaction.editReply({ embeds: [embed], components: [row] });
    }

    if (interaction.isChatInputCommand() && interaction.commandName === "bofetada") {
      const target = interaction.options.getUser("usuario", true);
      if (target.id === interaction.user.id) return interaction.reply({ content: "KKKK, vai dar bofetada em si mesmo? 💀", ephemeral: true });
      if (target.id === interaction.client.user.id) return interaction.reply({ content: "No Sentinela não, pô. 😭", ephemeral: true });

      await interaction.deferReply();
      const response = await fetch("https://nekos.best/api/v2/slap", {
        headers: { "User-Agent": "SentinelaDoAxel (https://github.com/okingudo/Sentinela-do-axel)" }
      });
      if (!response.ok) throw new Error(`NEKOSBEST respondeu com status ${response.status}`);
      const data = await response.json();
      const imageUrl = data.results?.[0]?.url;
      const animeName = data.results?.[0]?.anime_name;
      if (!imageUrl) throw new Error("A API não retornou uma imagem.");

      const button = new ButtonBuilder()
        .setCustomId(`slap:reply:${interaction.user.id}:${target.id}:1:${Date.now()}`)
        .setLabel("Retribuir bofetada").setEmoji("👋").setStyle(ButtonStyle.Primary);
      const sourceButton = new ButtonBuilder()
        .setCustomId(`anime:source:${encodeURIComponent(animeName || "")}`)
        .setLabel("Fonte da imagem").setEmoji("📺").setStyle(ButtonStyle.Secondary);
      const row = new ActionRowBuilder().addComponents(button, sourceButton);
      const embed = new EmbedBuilder().setColor(0xE57373)
        .setDescription(`👋 **${interaction.user}** deu uma bofetada em **${target}**!`)
        .setImage(imageUrl).setFooter({ text: "A bofetada pode ser retribuída por até 5 minutos." });
      return interaction.editReply({ embeds: [embed], components: [row] });
    }

    if (!interaction.isButton()) return;

    if (interaction.customId.startsWith("transfer:")) {
      const [,action,id]=interaction.customId.split(":");
      if(action!=="accept") return interaction.reply({content:"❌ Ação inválida.",ephemeral:true});
      const result=await respondTransfer(id,interaction.user.id,"accept");
      if(!result.ok) {
        const msgs={missing:"Transferência não encontrada.",unauthorized:"Essa transferência não é sua.",expired:"Prazo encerrado. Nenhum AXC foi descontado.",insufficient_funds:"Saldo insuficiente no momento da conclusão. Nada foi transferido.",completed:"Transferência já concluída.",declined:"Transferência já recusada."};
        return interaction.reply({content:"⏳ "+(msgs[result.reason]||"Transferência indisponível."),ephemeral:true});
      }
      if(result.status==="waiting") return interaction.update({content:`💸 **Transferência de AXC**\n✅ <@${interaction.user.id}> confirmou. Falta a outra pessoa.`,embeds:[],components:interaction.message.components});
      if(result.status==="reset") {
        const minutes=Math.max(1,Math.ceil((new Date(result.expiresAt).getTime()-Date.now())/60000));
        const original=`💸 <@${result.senderId}> propôs transferir **⛁ ${Number(result.amount).toLocaleString("pt-BR")} AXC** para <@${result.receiverId}>. Os dois precisam aceitar. Expira em ${minutes} minuto(s); nenhum saldo é descontado antes das duas confirmações.`;
        return interaction.update({content:original,embeds:[],components:interaction.message.components});
      }
      if(result.status==="completed") {
        const mentions=[...interaction.message.content.matchAll(/<@(\\d+)>/g)].map(match=>match[1]);
        const amount=interaction.message.content.match(/⛁ ([\\d.]+) AXC/)?.[1] || "—";
        const embed=new EmbedBuilder()
          .setColor(0x2ECC71)
          .setTitle("💸 Transferência de AXC")
          .addFields(
            {name:"Remetente",value:mentions[0]?`<@${mentions[0]}>`:"Não identificado",inline:true},
            {name:"Destinatário",value:mentions[1]?`<@${mentions[1]}>`:"Não identificado",inline:true},
            {name:"Valor",value:`⛁ ${amount} AXC`,inline:false}
          )
          .setDescription("✅ **Transferência concluída**\n\nOs dois usuários confirmaram.");
        return interaction.update({content:"",embeds:[embed],components:[]});
      }
      return interaction.update({content:interaction.message.content+"\n❌ **Transferência recusada. Nenhum AXC foi descontado.**",components:[]});
    }

    if (interaction.customId === "mission:claim") {
      await interaction.deferReply({ ephemeral: true });
      const result = await claimMissionRewards(interaction.user.id);
      if (!result.ok) {
        const messages = { missing: "Você ainda não tem missões de hoje.", claimed: "Você já resgatou as recompensas de hoje.", incomplete: "Conclua pelo menos uma missão antes de resgatar." };
        return interaction.editReply("⏳ " + (messages[result.reason] || "Não foi possível resgatar."));
      }
      return interaction.editReply(`🎉 Você resgatou **⛁ ${result.reward.toLocaleString("pt-BR")} AXC**!\n💰 Saldo atual: **${result.balance.toLocaleString("pt-BR")} AXC**`);
    }

    if (interaction.customId.startsWith("anime:source:")) {
      const encodedAnime = interaction.customId.slice("anime:source:".length);
      const animeName = decodeURIComponent(encodedAnime);
      const details = animeName
        ? `📺 **Anime:** ${animeName}`
        : "❌ A fonte não informou de qual anime é esta imagem.";
      return interaction.reply({ content: details, ephemeral: true });
    }

    if (interaction.customId.startsWith("slap:reply:")) {
      const [, , senderId, receiverId, countText, timestampText] = interaction.customId.split(":");
      const count = Number(countText);
      const startedAt = Number(timestampText);
      if (interaction.user.id !== receiverId) {
        return interaction.reply({ content: "Essa bofetada é para a pessoa mencionada, não para você. 😅", ephemeral: true });
      }
      if (!Number.isFinite(startedAt) || Date.now() - startedAt > 5 * 60 * 1000) {
        return interaction.reply({ content: "⏰ O prazo de 5 minutos para retribuir essa bofetada acabou!", ephemeral: true });
      }

      await interaction.deferUpdate();
      const response = await fetch("https://nekos.best/api/v2/slap", {
        headers: { "User-Agent": "SentinelaDoAxel (https://github.com/okingudo/Sentinela-do-axel)" }
      });
      if (!response.ok) throw new Error(`NEKOSBEST respondeu com status ${response.status}`);
      const data = await response.json();
      const imageUrl = data.results?.[0]?.url;
      const animeName = data.results?.[0]?.anime_name;
      if (!imageUrl) throw new Error("A API não retornou uma imagem.");

      const nextCount = count + 1;
      const nextButton = new ButtonBuilder()
        .setCustomId(`slap:reply:${receiverId}:${senderId}:${nextCount}:${Date.now()}`)
        .setLabel("Retribuir bofetada").setEmoji("👋").setStyle(ButtonStyle.Primary);
      const sourceButton = new ButtonBuilder()
        .setCustomId(`anime:source:${encodeURIComponent(animeName || "")}`)
        .setLabel("Fonte da imagem").setEmoji("📺").setStyle(ButtonStyle.Secondary);
      const nextRow = new ActionRowBuilder().addComponents(nextButton, sourceButton);
      const embed = new EmbedBuilder().setColor(0xE57373)
        .setDescription(`👋 **<@${receiverId}>** retribuiu a bofetada em **<@${senderId}>**!\\n\\n**Sequência: ${nextCount}x🔥**`)
        .setImage(imageUrl).setFooter({ text: "Agora a outra pessoa pode retribuir em até 5 minutos." });
      await interaction.message.edit({ embeds: [embed], components: [nextRow] });
      return;
    }

    if (interaction.customId.startsWith("hug:reply:")) {
      const [, , senderId, receiverId, countText, timestampText] = interaction.customId.split(":");
      const count = Number(countText);
      const startedAt = Number(timestampText);

      if (interaction.user.id !== receiverId) {
        return interaction.reply({ content: "Esse abraço é para a pessoa mencionada, não para você. 😅", ephemeral: true });
      }
      if (!Number.isFinite(startedAt) || Date.now() - startedAt > 5 * 60 * 1000) {
        return interaction.reply({ content: "⏰ O prazo de 5 minutos para retribuir esse abraço acabou!", ephemeral: true });
      }

      await interaction.deferUpdate();
      const response = await fetch("https://nekos.best/api/v2/hug", {
        headers: { "User-Agent": "SentinelaDoAxel (https://github.com/okingudo/Sentinela-do-axel)" }
      });
      if (!response.ok) throw new Error(`NEKOSBEST respondeu com status ${response.status}`);
      const data = await response.json();
      const imageUrl = data.results?.[0]?.url;
      const animeName = data.results?.[0]?.anime_name;
      if (!imageUrl) throw new Error("A API não retornou uma imagem.");

      const nextCount = count + 1;
      const nextButton = new ButtonBuilder()
        .setCustomId(`hug:reply:${receiverId}:${senderId}:${nextCount}:${Date.now()}`)
        .setLabel("Retribuir abraço")
        .setEmoji("🫂")
        .setStyle(ButtonStyle.Primary);
      const sourceButton = new ButtonBuilder().setCustomId(`anime:source:${encodeURIComponent(animeName || "")}`).setLabel("Fonte da imagem").setEmoji("📺").setStyle(ButtonStyle.Secondary);
      const nextRow = new ActionRowBuilder().addComponents(nextButton, sourceButton);
      const embed = new EmbedBuilder()
        .setColor(0x90CAF9)
        .setDescription(`🫂 **<@${receiverId}>** retribuiu o abraço em **<@${senderId}>**!\n\n**Sequência: ${nextCount}x🔥**`)
        .setImage(imageUrl)
        .setFooter({ text: "Agora a outra pessoa pode retribuir em até 5 minutos." });

      await interaction.message.edit({ embeds: [embed], components: [nextRow] });
      return;
    }

    if (interaction.customId.startsWith("kiss:reply:")) {
      const [, , senderId, receiverId, countText, timestampText] = interaction.customId.split(":");
      const count = Number(countText);
      const startedAt = Number(timestampText);

      if (interaction.user.id !== receiverId) {
        return interaction.reply({ content: "Esse beijo é para a pessoa mencionada, não para você. 😅", ephemeral: true });
      }
      if (!Number.isFinite(startedAt) || Date.now() - startedAt > 5 * 60 * 1000) {
        return interaction.reply({ content: "⏰ O prazo de 5 minutos para retribuir esse beijo acabou!", ephemeral: true });
      }

      await interaction.deferUpdate();
      const response = await fetch("https://nekos.best/api/v2/kiss", {
        headers: { "User-Agent": "SentinelaDoAxel (https://github.com/okingudo/Sentinela-do-axel)", "Accept": "application/json" }
      });
      if (!response.ok) throw new Error(`NEKOSBEST respondeu com status ${response.status}`);
      const data = await response.json();
      const imageUrl = data.results?.[0]?.url;
      const animeName = data.results?.[0]?.anime_name;
      if (!imageUrl) throw new Error("A API não retornou uma imagem.");

      await addMissionProgress(senderId, "kissback", 1);
      const nextCount = count + 1;
      const nextButton = new ButtonBuilder()
        .setCustomId(`kiss:reply:${receiverId}:${senderId}:${nextCount}:${Date.now()}`)
        .setLabel("Retribuir beijo")
        .setEmoji("💋")
        .setStyle(ButtonStyle.Primary);
      const sourceButton = new ButtonBuilder().setCustomId(`anime:source:${encodeURIComponent(animeName || "")}`).setLabel("Fonte da imagem").setEmoji("📺").setStyle(ButtonStyle.Secondary);
      const nextRow = new ActionRowBuilder().addComponents(nextButton, sourceButton);

      const embed = new EmbedBuilder()
        .setColor(0xF48FB1)
        .setDescription(`💋 **<@${receiverId}>** retribuiu o beijo em **<@${senderId}>**!\n\n**Sequência: ${nextCount}x🔥**`)
        .setImage(imageUrl)
        .setFooter({ text: "Agora a outra pessoa pode retribuir em até 5 minutos." });

      await interaction.message.edit({ embeds: [embed], components: [nextRow] });
      return;
    }

    if (interaction.customId === "sentinela:atualizar") {
      await interaction.deferReply({ ephemeral: true });

      const linkedUsername = await getLinkedAccount(interaction.user.id);
      if (!linkedUsername) {
        return interaction.editReply("❌ Você ainda não verificou sua conta Roblox. Clique em **Verificar** primeiro.");
      }

      const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID);
      const sync = await syncDiscordRoles(interaction.user.id, guild);

      if (!sync.ok) {
        return interaction.editReply("❌ " + sync.message);
      }

      const nickname = `${sync.rankPrefix} ${sync.username}`.slice(0, 32);
      let nicknameUpdated = true;
      try {
        await sync.member.setNickname(nickname, "Atualização manual da patente Roblox");
      } catch (error) {
        nicknameUpdated = false;
        console.error("Erro ao atualizar apelido do membro:", error);
      }

      return interaction.editReply(
        `✅ Patente atualizada! Sua conta **${sync.username}** está na patente **${sync.rankName}** e seus cargos foram sincronizados.${nicknameUpdated ? `\n🏷️ Apelido atualizado para **${nickname}**.` : "\n⚠️ Os cargos foram atualizados, mas não consegui alterar seu apelido. Verifique a permissão Gerenciar apelidos e a posição do cargo do bot."}`
      );
    }

    if (interaction.customId === "sentinela:verificar") {
      const required = [
        "ROBLOX_CLIENT_ID",
        "ROBLOX_CLIENT_SECRET",
        "ROBLOX_REDIRECT_URI",
        "DATABASE_URL",
        "DISCORD_GUILD_ID"
      ];
      const missing = required.filter((key) => !process.env[key]);
      if (missing.length) {
        return interaction.reply({
          content: "⚙️ A verificação ainda não está totalmente configurada. Falta: " + missing.join(", "),
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });
      const linkedUsername = await getLinkedAccount(interaction.user.id);
      const url = await createLink(interaction.user.id);
      const description = linkedUsername
        ? `Abra o link e entre com a sua conta do Roblox. Seus cargos serão sincronizados **na hora**. Você já verificou como **${linkedUsername}**. Deseja trocar de conta? É só fazer de novo; a antiga sai sozinha.\n-# Este link é só seu, vale 15 minutos e funciona uma vez. Não mande para ninguém.`
        : "Abra o link e entre com a sua conta do Roblox. Seus cargos serão sincronizados **na hora**.\n-# Este link é só seu, vale 15 minutos e funciona uma vez. Não mande para ninguém.";

      return interaction.editReply({
        content: `# Sua verificação\n\n${description}`,
        components: [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel("Entrar com Roblox")
              .setStyle(ButtonStyle.Link)
              .setURL(url)
          )
        ]
      });
    }
  } catch (error) {
    console.error("Erro ao processar interação:", error);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: "❌ Ocorreu um erro ao processar essa ação. Tente novamente mais tarde.",
        ephemeral: true
      }).catch(() => {});
    } else if (interaction.isRepliable() && interaction.deferred) {
      await interaction.editReply({
        content: "❌ Ocorreu um erro ao processar essa ação. Tente novamente mais tarde."
      }).catch(() => {});
    }
  }
});

if (!process.env.DISCORD_TOKEN) {
  throw new Error("A variável DISCORD_TOKEN não foi configurada.");
}

async function start() {
  const { DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID } = process.env;

  if (!DISCORD_CLIENT_ID || !DISCORD_GUILD_ID) {
    throw new Error("Configure DISCORD_CLIENT_ID e DISCORD_GUILD_ID no Render.");
  }

  const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
  const commands = [
    new SlashCommandBuilder().setName("missao").setDescription("Veja suas três missões diárias e resgate recompensas."),
    new SlashCommandBuilder()
      .setName("listar-cargos")
      .setDescription("Lista todos os cargos do servidor e seus IDs.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    new SlashCommandBuilder()
      .setName("setaxc")
      .setDescription("Adiciona ou remove AXC da carteira de um usuário (somente administradores).")
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addUserOption(o=>o.setName("usuario").setDescription("Usuário que terá o saldo alterado").setRequired(true))
      .addStringOption(o=>o.setName("acao").setDescription("Escolha se deseja adicionar ou remover AXC").setRequired(true)
        .addChoices({name:"Add",value:"add"},{name:"Remover",value:"remover"}))
      .addIntegerOption(o=>o.setName("quantidade").setDescription("Quantidade de AXC").setMinValue(1).setRequired(true)),
    new SlashCommandBuilder()
      .setName("saldo")
      .setDescription("Veja seu saldo de Axecoins."),
    new SlashCommandBuilder()
      .setName("cdp")
      .setDescription("Consulte sua própria situação de CDP."),
    new SlashCommandBuilder()
      .setName("daily")
      .setDescription("Resgate sua recompensa diária de Axecoins."),
    new SlashCommandBuilder().setName("transferir").setDescription("Transfira AXC com confirmação dos dois usuários.")
      .addUserOption(o=>o.setName("usuario").setDescription("Destinatário").setRequired(true))
      .addIntegerOption(o=>o.setName("valor").setDescription("Quantidade de AXC").setMinValue(1).setRequired(true))
      .addIntegerOption(o=>o.setName("expiracao").setDescription("Prazo em minutos (1 a 30; padrão 5)").setMinValue(1).setMaxValue(30).setRequired(false)),
    new SlashCommandBuilder()
      .setName("limpar")
      .setDescription("Apaga uma quantidade de mensagens recentes do canal.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption(option =>
        option.setName("quantidade")
          .setDescription("Quantidade de mensagens a apagar (1 a 1000).")
          .setMinValue(1)
          .setMaxValue(1000)
          .setRequired(true)
      )
      .addUserOption(option =>
        option.setName("usuario")
          .setDescription("Apagar somente mensagens deste usuário (opcional).")
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName("hide")
      .setDescription("Oculta o canal, opcionalmente até um cargo.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addRoleOption(option =>
        option.setName("cargo")
          .setDescription("Cargo limite; cargos acima dele poderão visualizar.")
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName("unhide")
      .setDescription("Deixa o canal visível novamente.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    new SlashCommandBuilder()
      .setName("lock")
      .setDescription("Bloqueia o canal, opcionalmente até um cargo.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addRoleOption(option =>
        option.setName("cargo")
          .setDescription("Cargo limite; cargos acima dele poderão escrever.")
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName("unlock")
      .setDescription("Libera o canal para todos.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    new SlashCommandBuilder()
      .setName("abraçar")
      .setDescription("Dê um abraço em alguém.")
      .addUserOption(option =>
        option.setName("usuario")
          .setDescription("Pessoa que receberá o abraço")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("beijar")
      .setDescription("Dê um beijo em alguém.")
      .addUserOption(option =>
        option.setName("usuario")
          .setDescription("Pessoa que receberá o beijo")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("bofetada")
      .setDescription("Dê uma bofetada em alguém.")
      .addUserOption(option =>
        option.setName("usuario")
          .setDescription("Pessoa que receberá a bofetada")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("ship")
      .setDescription("Veja a compatibilidade entre duas pessoas.")
      .addUserOption(option =>
        option.setName("usuario1")
          .setDescription("Primeira pessoa")
          .setRequired(true)
      )
      .addUserOption(option =>
        option.setName("usuario2")
          .setDescription("Segunda pessoa (opcional)")
          .setRequired(false)
      )
  ];

  await rest.put(
    Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID),
    { body: commands.map(command => command.toJSON()) }
  );
  console.log("Comandos slash registrados: /abraçar, /beijar e /ship");

  startWebServer(client);
  await client.login(DISCORD_TOKEN);
}

start().catch((error) => {
  console.error("Erro ao iniciar o Sentinela:", error);
  process.exit(1);
});


// Mensagens iniciais dos canais da Valdória. Publica apenas uma vez por canal.
const VALDORIA_MESSAGES_GUILD = "1587929598375759978";
const VALDORIA_CHANNEL_MESSAGES = {
  "boas-vindas": ["🏰 Bem-vindo(a) à **Valdória**!", "Aqui você pode construir sua história: fundar ou integrar um reino, desenvolver cidades, negociar, trabalhar e participar da política e da diplomacia.", "Leia #regras e #como-jogar antes de começar."],
  "regras": ["⚖️ **Regras gerais da Valdória**", "1. Respeite os outros jogadores.", "2. Não use hacks, exploits ou meios externos para obter vantagens.", "3. Não destrua, roube ou invada propriedades sem justificativa válida dentro das regras.", "4. Guerras precisam de motivo válido e declaração oficial à administração. Ataques aleatórios não são permitidos.", "5. Respeite tratados, acordos e termos de rendição.", "6. A administração pode intervir para resolver conflitos e garantir o cumprimento das regras.", "7. As regras gerais valem para todos os reinos; leis nacionais não podem contrariá-las."],
  "anúncios": ["📢 **Central de anúncios oficiais**", "Mudanças importantes, eventos, avisos da administração e comunicados gerais serão publicados aqui. Consulte este canal para acompanhar as novidades."],
  "como-jogar": ["🧭 **Como começar na Valdória**", "1. Entre no servidor Minecraft usando os dados em #informações-do-servidor.", "2. Conheça os reinos existentes ou converse com outros jogadores para entrar em um.", "3. Cada jogador começa com 1 chunk. Expansões podem ser compradas com pontos, conforme as regras territoriais.", "4. Para construir ou colocar blocos em um reino, é necessário possuir um terreno ou ter autorização do proprietário.", "5. Você pode trabalhar, negociar, participar do governo, fazer alianças e desenvolver seu território.", "6. Use os canais de cada assunto para registrar propostas, acordos e acontecimentos."],
  "informações-do-servidor": ["🎮 **Servidor Minecraft — Valdória**", "**Edição:** Bedrock", "**Endereço:** bedrock.valdoria.mc.mcfreehost.com", "**Porta:** 13684", "**Versão:** 1.26.71.1", "Se não conseguir entrar, confira a edição e a versão e procure a equipe em #suporte."],
  "registro-de-nações": ["🌍 **Registro oficial de nações**", "Use uma publicação para apresentar uma nova nação. Informe: nome, rei ou governante, bandeira, capital, região pretendida e cidadãos iniciais. A administração analisará o registro e poderá solicitar ajustes."],
  "mapa-de-valdória": ["🗺️ **Mapa de Valdória**", "Este canal reúne mapas gerais, imagens de regiões e atualizações geográficas. Não reivindique territórios apenas por uma imagem: siga o sistema oficial de terrenos."],
  "territórios": ["📍 **Registro de territórios**", "Documente seus terrenos e expansões. Informe reino, proprietário, localização/coordenadas e quantidade de chunks. Cada jogador começa com 1 chunk; expansões seguem os pontos e preços definidos."],
  "governantes": ["👑 **Governantes dos reinos**", "Este canal reúne os líderes e a estrutura de governo de cada nação. Informe reino, rei, vice-rei, ministros e governadores, quando existirem. Reinos recém-fundados podem começar apenas com um rei."],
  "leis-e-decretos": ["📜 **Leis e decretos**", "Publique leis internas e decretos dos reinos. As normas nacionais devem respeitar as regras gerais da Valdória e os direitos básicos dos cidadãos. Informe reino, autoridade responsável, texto e data."],
  "tribunal": ["⚖️ **Tribunal**", "Os julgamentos oficiais acontecem pelo Discord. O Ministro da Defesa é a autoridade judicial principal; na ausência dele, o Vice-Rei assume. Casos envolvendo o Ministro da Defesa são julgados pelo Vice-Rei. O acusado pode apresentar sua versão e evidências. Cidadãos podem acompanhar sem interromper."],
  "denúncias": ["📨 **Registro de denúncias**", "Abra uma publicação para cada denúncia. Informe envolvidos, o que aconteceu, quando e onde, além das provas disponíveis. Evite acusações sem fundamento e não publique dados pessoais. A administração encaminhará o caso para análise."],
  "prisões": ["🔒 **Registro de prisões**", "Registre apenas prisões e sentenças confirmadas. Informe jogador, reino, motivo, autoridade responsável, duração da pena e data prevista de liberação. Uma detenção inicial para levar alguém a julgamento não equivale a condenação."],
  "declarações-de-guerra": ["⚔️ **Declarações oficiais de guerra**", "Guerras precisam ser comunicadas à administração antes do início. Informe reinos envolvidos, motivo, objetivos e justificativas. Motivos válidos incluem disputas territoriais, quebra de tratados, invasão, dívidas e conflitos diplomáticos graves após tentativa de negociação."],
  "tratados-e-alianças": ["🤝 **Tratados e alianças**", "Publique acordos diplomáticos, alianças, pactos de não agressão e tratados de paz. Identifique os reinos participantes e descreva obrigações, condições e duração. As partes devem respeitar o que foi firmado."],
  "resultados-de-guerras": ["🏆 **Resultados e termos de guerra**", "Após o fim de uma guerra, registre os reinos envolvidos, vencedor, termos acordados e mudanças territoriais. A rendição pode manter o reino derrotado como subordinado ou resultar na perda de seu território, conforme as regras."],
  "comércio": ["💰 **Mercado e comércio entre jogadores**", "Anuncie ofertas, compras, vendas e trocas. Informe item ou serviço, quantidade, preço e condições de entrega. Os jogadores e reinos negociam entre si."],
  "empregos": ["🛠️ **Vagas e profissões**", "Reinos podem anunciar vagas neste fórum. Informe profissão, tarefas, remuneração, prazo e requisitos. O trabalhador combina as condições com o rei ou responsável e recebe seu registro de trabalho."],
  "banco": ["🏦 **Informações financeiras**", "Use este canal para publicar informações de serviços financeiros de um reino, como depósitos, transferências, empréstimos e dívidas, caso esse sistema esteja ativo. Registre valores e envolvidos com clareza. Não compartilhe senhas."],
  "impostos": ["🪙 **Impostos dos reinos**", "Os governos podem informar os tributos definidos em seu reino. Indique quem paga, valor ou percentual, frequência, finalidade e possíveis exceções."],
  "suporte": ["🛟 **Suporte da Valdória**", "Explique o problema, informe quando aconteceu e, se possível, envie uma captura de tela. Não publique senhas, tokens ou dados pessoais. A equipe responderá assim que possível."],
  "sugestões": ["💡 **Sugestões para a Valdória**", "Proponha melhorias, explique a ideia e o problema que ela resolve. As sugestões serão avaliadas pela administração; publicar uma proposta não significa que será aprovada."],
  "registros-administrativos": ["🗂️ **Registros administrativos — uso interno**", "Canal privado da equipe para registrar decisões, medidas aplicadas e alterações importantes. Mantenha os registros objetivos, com data, responsáveis e motivo."],
  "planejamento": ["📝 **Planejamento da equipe — uso interno**", "Espaço privado para organizar eventos, tarefas, melhorias e decisões futuras da administração. Registre responsáveis e próximos passos."]
};

async function publishValdoriaChannelMessages() {
  const guild = await client.guilds.fetch(VALDORIA_MESSAGES_GUILD).catch(() => null);
  if (!guild) return console.log("Valdória não encontrada; mensagens iniciais não publicadas.");
  await guild.channels.fetch();
  let published = 0;
  for (const [channelName, lines] of Object.entries(VALDORIA_CHANNEL_MESSAGES)) {
    const channel = guild.channels.cache.find(ch => ch.name === channelName && ch.isTextBased() && ch.messages);
    if (!channel) continue;
    const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
    if (!recent) continue;
    if (recent.some(message => message.author.id === client.user.id && message.content.includes("VALDORIA_STARTER_MESSAGE"))) continue;
    await channel.send({ content: "<!-- VALDORIA_STARTER_MESSAGE -->\n" + lines.join("\n\n"), allowedMentions: { parse: [] } });
    published++;
  }
  console.log("Mensagens iniciais da Valdória publicadas: " + published + ".");
}

client.once("clientReady", async () => {
  try {
    await publishValdoriaChannelMessages();
  } catch (error) {
    console.error("Erro ao publicar mensagens iniciais da Valdória:", error);
  }
});

// Remove o comando antigo da Valdória do Discord, sem afetar os comandos do EB do Axel.
client.once("clientReady", async () => {
  try {
    const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
    const route = Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, "1587929598375759978");
    const existing = await rest.get(route);
    const command = existing.find(item => item.name === "configurar_valdoria");
    if (command) {
      await rest.delete(Routes.applicationGuildCommand(process.env.DISCORD_CLIENT_ID, "1587929598375759978", command.id));
      console.log("Comando /configurar_valdoria removido do servidor Valdória.");
    }
  } catch (error) {
    console.error("Erro ao remover o comando antigo da Valdória:", error);
  }
});
