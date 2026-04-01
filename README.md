# GRIDMASTERS Carset Manager

Aplicativo Electron para instalar e remover carsets do GRIDMASTERS no `Automobilista 2`.

## O que ele faz

- Detecta a pasta do `Automobilista 2` automaticamente via Steam.
- Permite escolher a pasta manualmente se a deteccao automatica falhar.
- Consome automaticamente o catalogo publicado pelo painel em `/api/carsets`.
- Baixa o `.zip`, extrai para `Vehicles/Textures/CustomLiveries/Overrides` e registra os arquivos instalados para remocao futura.

## Comandos

```bash
npm install
npm run dev
npm run pack
npm run dist
```

## Saidas geradas

- App desempacotado: `desktop-app/dist/win-unpacked/`
- Instalador `.exe`: `desktop-app/dist/GRID Masters Carset Installer Setup 1.0.0.exe`

## Como o app encontra o painel

O usuario final nao precisa digitar URL nenhuma. O aplicativo tenta localizar o painel nesta ordem:

```text
process.env.GRIDMASTERS_PANEL_URL
process.env.BASE_URL
https://gridmasters.xyz
http://localhost:3060
http://localhost:3000
```

Depois disso ele carrega automaticamente os carsets por campeonato pelo endpoint `/api/carsets`.
