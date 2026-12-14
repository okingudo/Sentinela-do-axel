# Sentinela do Axel

Bot de verificação do EB do Axel.

## Recursos atuais

- Comando `/painel` para publicar o painel de verificação.
- Botão **Verificar** (resposta temporária enquanto o OAuth Roblox é integrado).
- Botão **Atualizar cargos** (resposta temporária enquanto a sincronização é integrada).

## Configuração

Configure estas variáveis no ambiente de hospedagem:

- `DISCORD_TOKEN`: token do bot Discord.
- `DISCORD_CLIENT_ID`: ID da aplicação Discord.
- `DISCORD_GUILD_ID`: ID do servidor Discord onde o comando será registrado.

Nunca coloque tokens ou segredos neste repositório.

## Executar

```bash
npm install
npm run register
npm start
```

O comando `/painel` fica disponível para membros com a permissão **Gerenciar servidor**.

## Próximas etapas

1. Implementar o fluxo oficial de autenticação Roblox OAuth.
2. Consultar a patente do usuário no grupo Roblox 98950517.
3. Associar o Discord ao Roblox e sincronizar os cargos configurados.
