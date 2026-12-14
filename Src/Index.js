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

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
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
          "• **Atualizar cargos:** consulta seu grupo e sincroniza sua patente."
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
      return interaction.reply({
        content:
          "🛡️ **Verificação Roblox**\n\n" +
          "A vinculação segura por OAuth ainda está sendo configurada. " +
          "Nenhuma senha Roblox será solicitada pelo Sentinela.",
        ephemeral: true
      });
    }

    if (interaction.customId === "sentinela:atualizar") {
      return interaction.reply({
        content:
          "🔄 **Atualização de cargos**\n\n" +
          "Primeiro, conclua a vinculação da sua conta Roblox pelo botão **Verificar**. " +
          "A sincronização automática de patentes ainda está sendo configurada.",
        ephemeral: true
      });
    }
  } catch (error) {
    console.error("Erro ao processar interação:", error);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: "❌ Ocorreu um erro ao processar essa ação. Tente novamente mais tarde.",
        ephemeral: true
      }).catch(() => {});
    }
  }
});

if (!process.env.DISCORD_TOKEN) {
  throw new Error("A variável DISCORD_TOKEN não foi configurada.");
}

client.login(process.env.DISCORD_TOKEN);
