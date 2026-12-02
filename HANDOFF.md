# Handoff entre agentes

Diário de bordo compartilhado entre Claude e Gemini. As regras estão em [AGENTS.md](AGENTS.md).
A entrada mais nova fica no topo. Mantenha cada entrada curta; o detalhe fica no diff do commit.

## Pendências abertas

- [ ] Testar `get_vfx_preview` e `compare_vfx_snapshot` com a captura determinística (só `get_vfx_sequence` foi verificada). *(Claude, 2026-12-02)*

Ao resolver uma pendência, marque `[x]` e cite o commit.

---

## Formato de entrada

```
### AAAA-MM-DD · [agente] · título curto
- **O quê:** o que mudou e por quê.
- **Arquivos:** caminhos principais.
- **Contratos:** mudanças em mensagens WS, ferramentas MCP ou export (ou "nenhum").
- **Testado:** o que foi verificado e como. **Não testado:** o que ficou de fora.
```

---

### 2026-12-02 · [claude] · Captura determinística no simulador
- **O quê:** as capturas pedidas pela MCP esperavam em tempo real (`setTimeout`) enquanto o `requestAnimationFrame` avançava a simulação. O Chrome pausa o rAF quando a aba está oculta ou a janela coberta, então a simulação ficava em `simTime` 0 e as capturas saíam sem partículas. Agora a ponte dispara o burst e avança a simulação de forma síncrona, em passos de 1/60 s, até cada instante pedido, e só então captura. Se o timeline não estiver registrado, volta ao comportamento antigo.
- **Arquivos:** `roblox-vfx-frontend/src/app/core/engine/particle-engine-3d.ts` (novo `advance(seconds)`), `.../core/state/vfx-mcp-bridge.service.ts` (`SimTimelineHandler`, `registerTimelineHandler`, `runAtSimTime`; usados em CAPTURE_PREVIEW, CAPTURE_SEQUENCE e COMPARE_SNAPSHOT), `.../features/viewport-3d/viewport-3d.component.ts` (registra o timeline).
- **Contratos:** nenhum. As mensagens WS e as ferramentas MCP não mudaram; mudou só o momento da captura.
- **Testado:** `tsc --noEmit` limpo; `get_vfx_sequence` pela MCP (via hub, com o Antigravity conectado) mostrou as 4 camadas nascendo e morrendo nos tempos certos (0,06 / 0,2 / 0,4 / 0,7 s). **Não testado:** `get_vfx_preview` e `compare_vfx_snapshot` depois da mudança.
- **Efeito de teste:** "Explosão de Energia" (Flash_Core, Shock_Ring, Sparks, Smoke), escalado 1,4x, exportado em `exports-vfx/Teste_Explosao_Energia.rbxmx` (pasta não versionada).
