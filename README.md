# Sentinela do Axel

Bot de verificação do EB do Axel (grupo Roblox **98950517**).

## Recursos implementados

- Comando `/painel` para publicar o painel.
- Botão **Verificar** inicia o fluxo oficial Roblox OAuth com PKCE.
- O callback salva o vínculo entre Discord e Roblox no PostgreSQL.
- Botão **Atualizar cargos** consulta a patente no grupo e sincroniza o cargo configurado.
- O bot não solicita nem armazena a senha Roblox.

## Variáveis de ambiente

Use `.env.example` como referência e configure os valores diretamente na hospedagem:

- `DISCORD_TOKEN`: token do bot Discord.
- `DISCORD_CLIENT_ID`: ID da aplicação Discord.
- `DISCORD_GUILD_ID`: ID do servidor Discord.
- `DATABASE_URL`: conexão PostgreSQL do projeto Neon.
- `ROBLOX_CLIENT_ID` e `ROBLOX_CLIENT_SECRET`: credenciais do aplicativo Roblox OAuth.
- `ROBLOX_REDIRECT_URI`: URL pública terminando em `/roblox/callback`.
- `ROBLOX_ROLE_MAP`: JSON com o nome exato de cada patente Roblox e o ID do cargo Discord correspondente.
- `PORT`: porta HTTP (a hospedagem normalmente fornece esse valor).

Nunca coloque tokens, senhas ou segredos neste repositório.

## Executar

```bash
npm install
npm run register
npm start
```

O comando `/painel` fica disponível para membros com a permissão **Gerenciar servidor**. O bot precisa da permissão **Gerenciar cargos** e deve ficar acima dos cargos que irá atribuir.

## Configurar o OAuth Roblox

Cadastre o URL de callback exato em `ROBLOX_REDIRECT_URI`. O escopo solicitado é `openid profile`. O fluxo usa PKCE e valida o parâmetro `state`.

## Observações

- A sincronização só atribui cargos presentes em `ROBLOX_ROLE_MAP`.
- Os cargos antigos removidos pelo bot são somente os IDs listados nesse mapeamento.
- O estado OAuth pendente fica em memória; por isso, mantenha a instância estável durante o login.
