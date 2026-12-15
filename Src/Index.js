require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder
} = require("discord.js");
const { createLink, getLinkedAccount, syncDiscordRoles, unlinkAccount, startWebServer } = require("./roblox");

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

const PANEL_CHANNEL_ID = "1567587626905505812";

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
    new ButtonBuilder()
      .setLabel("Como se verificar")
      .setEmoji("📹")
      .setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/${process.env.DISCORD_GUILD_ID}/1568747734717169785`),
    new ButtonBuilder()
      .setCustomId("sentinela:desvincular")
      .setLabel("Desvincular conta")
      .setEmoji("🔗")
      .setStyle(ButtonStyle.Danger)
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

client.once("clientReady", async () => {
  console.log(`Sentinela iniciado como ${client.user.tag}`);
  try {
    await publishOrUpdatePanel();
  } catch (error) {
    console.error("Erro ao publicar/atualizar o painel permanente:", error);
  }
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (!interaction.isButton()) return;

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

      return interaction.editReply(
        `✅ Patente atualizada! Sua conta **${sync.username}** está na patente **${sync.rankName}** e seus cargos foram sincronizados.`
      );
    }

    if (interaction.customId === "sentinela:desvincular") {
      const linkedUsername = await getLinkedAccount(interaction.user.id);
      if (!linkedUsername) {
        return interaction.reply({ content: "❌ Você não possui uma conta Roblox vinculada.", ephemeral: true });
      }

      return interaction.reply({
        content: `⚠️ Tem certeza de que deseja desvincular a conta **${linkedUsername}**? Os cargos de patente sincronizados pelo Sentinela também serão removidos.`,
        components: [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId("sentinela:desvincular:confirmar")
              .setLabel("Sim, desvincular")
              .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
              .setCustomId("sentinela:desvincular:cancelar")
              .setLabel("Cancelar")
              .setStyle(ButtonStyle.Secondary)
          )
        ],
        ephemeral: true
      });
    }

    if (interaction.customId === "sentinela:desvincular:cancelar") {
      return interaction.update({ content: "Desvinculação cancelada. Sua conta continua vinculada.", components: [] });
    }

    if (interaction.customId === "sentinela:desvincular:confirmar") {
      await interaction.deferUpdate();
      const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID);
      const result = await unlinkAccount(interaction.user.id, guild);

      if (!result.ok) {
        return interaction.editReply({ content: "❌ " + result.message, components: [] });
      }

      return interaction.editReply({
        content: `✅ A conta Roblox **${result.username}** foi desvinculada e os cargos de patente sincronizados pelo Sentinela foram removidos.`,
        components: []
      });
    }

    if (interaction.customId === "sentinela:verificar") {
      const required = [
        "ROBLOX_CLIENT_ID",
        "ROBLOX_CLIENT_SECRET",
        "ROBLOX_REDIRECT_URI",
        "DATABASE_URL",
        "ROBLOX_ROLE_MAP",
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
        ? `Abra o link e entre com a sua conta do Roblox. Os cargos e o apelido chegam **na hora**. Você já verificou como **${linkedUsername}**. Deseja trocar de conta? É só fazer de novo; a antiga sai sozinha.\n-# Este link é só seu, vale 15 minutos e funciona uma vez. Não mande para ninguém.`
        : "Abra o link e entre com a sua conta do Roblox. Os cargos chegam **na hora**.\n-# Este link é só seu, vale 15 minutos e funciona uma vez. Não mande para ninguém.";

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
  await rest.put(
    Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID),
    { body: [] }
  );
  console.log("Comando /painel removido; o painel será publicado automaticamente.");

  startWebServer(client);
  await client.login(DISCORD_TOKEN);
}

start().catch((error) => {
  console.error("Erro ao iniciar o Sentinela:", error);
  process.exit(1);
});
