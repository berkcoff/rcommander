# Zone MCP

**Локальный MCP-сервер и Windows-агент для управляемой автоматизации Windows.**

Статус: **Stage 0 и Stage 1 завершены; Stage 2 Security Engine: базовые механизмы реализованы, security gates открыты; T2 loopback HTTP host реализован**
Рабочий каталог: `C:\Users\evgeny\zone-mcp`  
Основной клиент: ChatGPT (Secure MCP Tunnel, при наличии доступа к Custom MCP).  
Целевая ОС: Windows 11 x64. Текущий dev-host: Windows 10 Pro build 19045 x64.  
Runtime: Node.js v26.13.1, npm 12.2.3, PowerShell 7.6.10, Git 2.56.1.  
Протокол: MCP; stdio для локальной разработки и Streamable HTTP на loopback для целевого Host; Secure MCP Tunnel — будущий приватный путь ChatGPT-подключения.

## Цель

Создать самостоятельный, модульный MCP-сервис, который позволяет модели выполнять разрешённые файловые, командные, процессные, оконные, desktop- и Git-операции на компьютере пользователя. Каждая операция проходит централизованную авторизацию, проверку области действия, аудит и контроль результата.

Zone MCP не является оболочкой для неограниченного PowerShell. Модель не получает прямую оболочку Windows и не обходит защиту через Desktop Automation.

## Основные правила

1. **Deny by default:** неизвестные операции, пути, программы и области доступа запрещены.
2. **Allowlist:** разрешения выдаются по конкретным путям, операциям, исполняемым файлам и ресурсам.
3. **Секреты:** доступ возможен только по отдельному запросу с объяснением цели, точного объекта, действия и последствий; требуется явное подтверждение пользователя через доверенный канал. Общий текст модели или параметр MCP-вызова не является подтверждением. Разрешение одноразовое и scope-bound.
4. **Least privilege:** обычная учётная запись Windows; повышение привилегий — отдельный согласуемый сценарий.
5. **No silent destructive actions:** удаление, перезапись, завершение процессов и другие разрушительные действия требуют плана и подтверждения.
6. **No arbitrary shell:** команды выполняются через каталог типизированных действий/разрешённых команд. Произвольный текст PowerShell не является штатным интерфейсом.
7. **Audit:** фиксируются субъект, операция, scope, решение политики, время и результат; секретные значения исключаются.
8. **Tunnel:** Secure MCP Tunnel; не открывать входящие порты роутера.
9. **Изоляция модулей:** MCP transport, policy engine, Windows agent и бизнес-операции разделены.
10. **Безопасные Git-практики:** никакого слепого `git add .`, `git add -A`, force push, reset/rebase или перезаписи чужой работы.

## Документы

- [Устав проекта](docs/PROJECT_CHARTER.md)
- [Архитектура системы](docs/architecture/SYSTEM_ARCHITECTURE.md)
- [Модель безопасности](docs/security/SECURITY_POLICY.md)
- [OAuth Authorization для ChatGPT MCP](docs/security/OAUTH_AUTHORIZATION.md)
- [Идентификация ChatGPT и сетевые требования](docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md)
- [Реализация Stage 2 Security Engine](docs/security/STAGE2_IMPLEMENTATION.md)
- [Каталог MCP-инструментов](docs/specifications/MCP_TOOL_CATALOG.md)
- [Спецификация модулей](docs/specifications/MODULE_SPECIFICATIONS.md)
- [Secure MCP Tunnel](docs/architecture/TRANSPORT_AND_TUNNEL.md)
- [Конфигурация, данные и аудит](docs/architecture/DATA_CONFIG_AUDIT.md)
- [Стратегия тестирования](docs/TEST_STRATEGY.md)
- [Этапы и ROADMAP](docs/ROADMAP.md)
- [Журнал решений](docs/DECISION_LOG.md)
- [Проверка Stage 0](docs/STAGE0_REVIEW.md)
- [Проверка Stage 1](docs/STAGE1_BOOTSTRAP.md)
- [Базовая линия SDK](docs/SDK_BASELINE.md)
- [Эксплуатация](docs/operations/OPERATIONS_RUNBOOK.md)

## Статус разработки

Stage 0 and Stage 1 are complete. Stage 2 Security Engine foundations are implemented; security integration gates remain open. T2 adds a loopback-only Streamable HTTP entry point while preserving stdio. Both transports expose only system_info. The HTTP endpoint has no OAuth yet and must not be exposed through Secure MCP Tunnel or any non-loopback listener. Filesystem, command, secret, process, desktop, window, keyboard, mouse and Git capabilities remain disabled. Trusted owner-approval UX and OS-boundary hardening are still open.

## Проверенная среда

| Компонент | Фактическое значение |
|---|---|
| Устройство | Home-PC |
| ОС | Windows 10 Pro, 10.0.19045, x64 |
| Целевая ОС проекта | Windows 11 x64 |
| Node.js | v26.13.1 |
| npm | 12.2.3 |
| PowerShell 7 | 7.6.10 |
| Windows PowerShell | 5.1.19041.6456 |
| Git | 2.56.1.windows.2 |
| MCP server/client | 2.4.0 / 2.4.0 |
| MCP Node adapter | 2.1.2 |

Node.js 26 удовлетворяет опубликованному SDK требованию Node.js 20+. Наличие Windows 10 на dev-host не меняет утверждённую целевую платформу; Windows 11 compatibility остаётся отдельной проверкой.

## SDK versioning

Официальный MCP TypeScript SDK v2 — основная ветка репозитория. Текущая проверенная npm-версия пакетов server/client — 2.4.0. Зафиксировать точные версии в package.json и package-lock.json. Обновления выполнять только отдельным изменением с тестами и проверкой release notes.


### Local activation and OAuth boundaries

The owner-approved ZM-012 authorization model and local PowerShell activation/IPC design are recorded in [Owner Authorization Modes](docs/security/OWNER_AUTHORIZATION_MODES.md) and [Local Activation Handoff and IPC Design](docs/security/LOCAL_ACTIVATION_IPC_DESIGN.md). ZM-013 covers OAuth 2.1 + PKCE for ChatGPT-to-MCP request authentication; ZM-014 requires the actual ChatGPT account to be verified for local pairing through an official OpenAI mechanism. OpenAI's documented local Sign in with ChatGPT flow uses a loopback callback; eligibility and identity-only scope availability remain open. The two token purposes must remain separate. Zone MCP acts as a Resource Server for MCP requests and does not issue those tokens. The local activation channel is not implemented; all OS capabilities remain disabled and the default approval channel remains deny-only.

### Local HTTP development endpoint

Run `npm run build` and then `npm run start:http` to start the loopback-only endpoint at `http://127.0.0.1:32145/mcp`. Set `ZONE_MCP_HTTP_PORT` to choose another local port. The config schema accepts `stdio` and `http`, but the current startup entry points are selected explicitly and do not yet load the config file to choose a transport. This development endpoint has no OAuth yet, exposes only `system_info`, and must not be connected to Secure MCP Tunnel until the OAuth/resource-server and local endpoint security gates are closed.
