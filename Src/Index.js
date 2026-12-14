require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits
} = require("discord.js");
const { createLink, syncDiscordRoles, startWebServer } = require("./roblox");

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]
});

client.once("ready", () => {
  console.log(`Sentinela iniciado como ${client.user.tag}`);
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName !== "painel") return;

      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: "❌ Você precisa da permissão **Gerenciar servidor** para publicar o painel.",
          ephemeral: true
        });
      }

      const embed = new EmbedBuilder()
        .setColor(0xC9A227)
        .setTitle("🛡️ Sentinela do Axel")
        .setDescription(
          "Bem-vindo ao posto de verificação do **EB do Axel**.\n\n" +
          "Use os botões abaixo para vincular sua conta Roblox ou atualizar seus cargos no Discord.\n\n" +
          "• **Verificar:** vincula sua conta Roblox com segurança.\n" +
          "• **Atualizar cargos:** consulta sua patente e sincroniza seus cargos."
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
          .setLabel("Atualizar cargos")
          .setEmoji("🔄")
          .setStyle(ButtonStyle.Primary)
      );

      return interaction.reply({ embeds: [embed], components: [row] });
    }

    if (!interaction.isButton()) return;

    if (interaction.customId === "sentinela:verificar") {
      const required = [
        "ROBLOX_CLIENT_ID",
        "ROBLOX_CLIENT_SECRET",
        "ROBLOX_REDIRECT_URI",
        "DATABASE_URL"
      ];
      const missing = required.filter((key) => !process.env[key]);
      if (missing.length) {
        return interaction.reply({
          content: "⚙️ A verificação ainda não foi ativada pelo administrador do bot. Falta configurar: " + missing.join(", "),
          ephemeral: true
        });
      }

      const url = createLink(interaction.user.id);
      return interaction.reply({
        content: "🛡️ **Vincule sua conta Roblox pelo botão abaixo.** O Sentinela nunca pede sua senha.",
        components: [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel("Entrar com Roblox")
              .setStyle(ButtonStyle.Link)
              .setURL(url)
          )
        ],
        ephemeral: true
      });
    }

    if (interaction.customId === "sentinela:atualizar") {
      await interaction.deferReply({ ephemeral: true });
      const result = await syncDiscordRoles(interaction.user.id, interaction.guild);
      return interaction.editReply({
        content: result.ok ? "✅ " + result.message : "ℹ️ " + result.message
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

startWebServer();
client.login(process.env.DISCORD_TOKEN);
