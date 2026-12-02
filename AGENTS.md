# Regras para agentes de IA neste repositório

Este projeto é editado por mais de um agente: **Claude** (Claude Code) e **Gemini** (Antigravity).
Nenhum dos dois lembra o que o outro fez. O repositório é a memória compartilhada.

## Ao começar uma tarefa

1. Leia o [HANDOFF.md](HANDOFF.md), sobretudo as entradas mais recentes e a seção "Pendências abertas".
2. Rode `git log --oneline -15` e `git status`.
   - Commits com prefixo `[claude]` ou `[gemini]` são do outro agente. Leia o diff (`git show <hash>`) antes de mexer nos mesmos arquivos.
   - Alterações não commitadas que você não fez podem ser trabalho em andamento do outro agente ou do usuário. Não as descarte nem as inclua no seu commit sem perguntar.

## Ao terminar uma mudança

1. Adicione uma entrada no topo do HANDOFF.md, no formato indicado lá.
2. Faça o commit do seu trabalho com o prefixo do agente:
   - `[claude] fix: ...`, `[gemini] feat: ...` (o resto segue Conventional Commits).
   - Inclua no mesmo commit a entrada do HANDOFF.md.
3. Não faça push. Quem faz push é o usuário.

## Convivência

- Não reverta nem reescreva mudanças do outro agente sem pedir ao usuário. Se discordar, registre no HANDOFF.md como pendência e explique.
- Se mudar um contrato compartilhado (mensagens WebSocket entre `roblox-vfx-mcp` e `roblox-vfx-frontend`, schemas das ferramentas MCP, formato do `.rbxmx`), descreva a mudança no HANDOFF.md, porque o outro agente depende disso.
- Diga no HANDOFF.md o que **não** foi testado. "Compila" e "testei no simulador" são coisas diferentes.

## Mapa rápido

- `roblox-vfx-mcp/`: servidor MCP (Node + TypeScript). Compile com `npm run build`; o `dist/` não é versionado.
- `roblox-vfx-frontend/`: simulador (Angular + Three.js), em http://localhost:4200.
- O hub WebSocket fica na porta 8765 e é compartilhado: vários MCPs (Claude, Antigravity...) podem se conectar ao mesmo simulador.
