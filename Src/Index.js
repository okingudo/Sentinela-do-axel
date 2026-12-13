
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require("discord.js");

require("dotenv").config();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds
  ]
});

client.once("ready", () => {
  console.log(`Sentinela iniciado como ${client.user.tag}`);
});

client.on("interactionCreate", async (interaction) => {
  if (!interaction.isButton()) return;

  if (interaction.customId === "verificar") {
    return interaction.reply({
      content: "🛡️ **Posto de Verificação**\n\nO sistema de vinculação Roblox será iniciado em breve.",
      ephemeral: true
    });
  }

  if (interaction.customId === "atualizar_cargos") {
    return interaction.reply({
      content: "🔄 A atualização de cargos será disponibilizada em breve.",
      ephemeral: true
    });
  }
});

client.login(process.env.DISCORD_TOKEN);
