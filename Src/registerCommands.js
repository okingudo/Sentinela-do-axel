require("dotenv").config();
const { REST, Routes, SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");

const command = new SlashCommandBuilder()
  .setName("painel")
  .setDescription("Publica o painel de verificação do Sentinela")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

async function main() {
  const { DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID } = process.env;
  if (!DISCORD_TOKEN || !DISCORD_CLIENT_ID || !DISCORD_GUILD_ID) {
    throw new Error("Configure DISCORD_TOKEN, DISCORD_CLIENT_ID e DISCORD_GUILD_ID.");
  }
  const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
  await rest.put(
    Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID),
    { body: [command.toJSON()] }
  );
  console.log("Comando /painel registrado.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
