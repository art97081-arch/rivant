# Полный аудит Rivant и сводка последних работ — 2026-08-19

## Итог

**Вердикт: текущий рабочий каталог не готов к общему commit/push и не готов к production deployment.**

Auth v1, серверный расчёт курса, гостевой сценарий и новый клиентский интерфейс собраны в один большой незакоммиченный релизный пакет. Базовые проверки проходят, но полный браузерный прогон имеет две регрессии, а ручной обзор нашёл блокеры в гостевом создании сделки, Phone Auth и клиентских разделах Orders/Account/AML.

Ни production Supabase, ни production deployment в рамках этого аудита не изменялись и не проверялись. Все выводы о staging основаны на коде, документации и ранее записанных результатах; реальный внешний Auth-провайдер повторно не запускался.

| Уровень                               | Количество | Значение                                                             |
| ------------------------------------- | ---------: | -------------------------------------------------------------------- |
| Critical                              |          0 | немедленного компрометационного пути не найдено                      |
| P1 release blocker                    |          3 | нельзя включать соответствующий сценарий в beta до исправления       |
| P2 before provider/feature enablement |          3 | блокирует отдельный провайдер или создаёт эксплуатационный риск      |
| P3 hygiene/documentation              |          3 | не ломает основной поток, но должно быть закрыто до релизного commit |

## Что сделано после последнего commit

Последний commit — `ffef9f6` от 2026-08-04 (`feat: prepare Rivant closed beta release candidate`). Вся последующая работа остаётся локальной и незакоммиченной.

Текущее изменение включает:

1. Auth v1 для Client через Email OTP, Telegram OIDC и Phone OTP с обязательным TOTP/AAL2.
2. Единый закрытый invite/password/TOTP/activation поток для Merchant, Support и Admin.
3. Админский центр управления приглашениями, активацией, приостановкой и возвратом доступа.
4. Миграции `010`, `011` и `012` для Auth v1, Phone identities и guest deals.
5. Гостевой запуск сделки с Telegram-контактом, зашифрованным на сервере, и возвратом к активной сделке по HttpOnly cookie.
6. Одинаковую цену для зарегистрированного и гостевого клиента; искусственного `-0,1` и отдельного гостевого ухудшения курса в коде нет.
7. Серверный preview курса Rapira, расчёт отправляемого USDT, пятиминутный таймер и круговой индикатор обновления.
8. Обновлённый клиентский экран обмена и мобильную навигацию.
9. Расширенные API, Auth, guest и Playwright-тесты, а также release/staging документацию.

Рабочий каталог содержит 58 изменённых tracked-файлов и 87 новых untracked-файлов. Staged-файлов нет. Tracked diff: 1 389 добавлений и 210 удалений; новые файлы в эту статистику не входят.

## Готовность по направлениям

| Направление                | Статус                                    | Основание                                                                                                                                                                            |
| -------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Email OTP → TOTP → Client  | Условно готово к повторному staging-тесту | код и локальные тесты проходят; пользователь сообщил об успешном Email OTP/TOTP, но durable staging-отчёт всё ещё отмечает Email как `BLOCKED` и не фиксирует полную negative matrix |
| Staff invite/password/TOTP | Staging-подтверждено для `010–011`        | существующий staging-отчёт фиксирует закрытые роли, AAL2, activation/suspension и beta isolation                                                                                     |
| Telegram OIDC              | Заблокировано внешней конфигурацией       | нет подтверждённых real-provider Client ID/Secret и real callback-теста                                                                                                              |
| Phone OTP                  | Не готово к включению                     | после TOTP Phone auth method отклоняется приложением и БД                                                                                                                            |
| Guest deal                 | Не готово к включению                     | возможны две активные сделки при конкурентных запросах; миграция `012` не имеет отдельного runtime DB-security подтверждения                                                         |
| Pricing preview/timer      | Функционально работает                    | серверный расчёт, UI курса/USDT и обновление проходят целевые тесты; отсутствует application-level abuse control                                                                     |
| Orders/Account/AML         | Не готово как реальный Client cabinet     | после реального Auth показываются mock/localStorage данные; AML возвращает заранее заданный результат                                                                                |
| Production                 | Не трогалось и не одобрено                | нет production migration, ENV, SMTP smoke или deployment evidence                                                                                                                    |

## Найденные проблемы

### P1-1. Гостевой пользователь может создать две активные сделки конкурентными запросами

`app/api/guest/deals/route.ts:43-79` сначала читает `activeDealId`, затем создаёт сделку и только после этого прикрепляет её к guest session. `guest_deal_attach` в `supabase/migrations/012_client_phone_and_guest_deals.sql:446-485` отклоняет второе прикрепление, но к этому моменту вторая сделка уже создана.

Два параллельных POST с одним guest cookie и разными idempotency keys могут оба увидеть пустой `activeDealId` и создать по сделке. Одна прикрепится, вторая останется отдельной незавершённой сделкой того же guest profile. Это нарушает правило «одна активная гостевая сделка» и создаёт операционный/финансовый риск.

**Нужно:** объединить создание сделки и claim guest session в одну транзакционную RPC с блокировкой строки session либо ввести предварительное атомарное резервирование и DB-инвариант. Добавить реальный concurrent test с двумя запросами.

### P1-2. Реальный Client получает mock Orders/Account/AML

- `app/orders/page.tsx:28-41` берёт все сделки из `useMockStore`, а Auth v1 только открывает страницу.
- `app/account/page.tsx:58-93` строит статистику из mock deals и хранит методы/отзывы в `localStorage`.
- `app/aml/page.tsx:5-18,78-102` показывает заранее заданные адрес, риск и рекомендацию; кнопка не вызывает backend.
- `lib/mock-store.tsx:256-266` инициализирует общее состояние seed mock deals.

В результате зарегистрированный пользователь может увидеть демонстрационные сделки и AML-результат как будто это его реальные данные, а реальные DB deals в кабинете не отображаются. Это противоречит требованию «после регистрации открывается AML и панель его заказов».

**Нужно:** подключить Orders/Account к защищённому Client API с фильтрацией по server-side actor. До появления настоящего AML backend скрыть действие либо явно обозначить весь экран как демо/«скоро» и не выдавать фиксированный риск за результат проверки.

### P1-3. На мобильном экране нижняя навигация перекрывает CTA обмена

Полный Playwright-тест `responsive client screens have no horizontal overflow and preserve the CTA` упал: нижняя граница кнопки находится на `809.56px`, верхняя граница навигации — на `762px`. Screenshot review подтверждает, что фиксированная панель перекрывает кнопку и подпись под ней.

Затронуты `app/page.tsx:696-719` и fixed navigation в `app/globals.css:2553-2577`. Одного общего `body padding-bottom` недостаточно для того положения CTA, которое проверяет текущий UX-тест.

**Нужно:** обеспечить видимую безопасную зону над bottom nav для CTA на поддерживаемых mobile viewport/safe-area и повторить screenshot review.

### P2-1. Phone OTP не может завершить AAL2 session

`app/api/auth/v1/mfa/verify/route.ts:43-47` считает клиентскими только `supabase_telegram_mfa` и `supabase_email_otp_mfa`. `supabase_phone_otp_mfa` отклоняется после успешного TOTP.

Дополнительно `auth_v1_create_session` в `supabase/migrations/011_auth_v1_closed_roles.sql:731-745` допускает только Telegram/Email. Миграция `012` расширяет ограничения и identities, но не заменяет эту функцию.

Текущий smoke test проверяет наличие Phone-строк и отдельно authorization helper, но не проходит Phone OTP → TOTP → persisted session целиком.

**Нужно:** исправить обе allowlist/provider mappings и добавить end-to-end/DB test. До этого `CLIENT_PHONE_AUTH_ENABLED` и SMS confirmation flag должны оставаться `false`.

### P2-2. Публичные pricing/guest endpoints не имеют application-level защиты от abuse

`/api/pricing/preview` доступен без аккаунта при guest feature и для каждого запроса вызывает Rapira, затем читает pricing config/tiers через service-role (`app/api/pricing/preview/route.ts:7-24`, `lib/api/deals.ts:253-274,348-397`). Same-origin проверка не является rate limit: внешний клиент может установить нужный `Origin` header.

Cookie-less guest creation также создаёт новую anonymous Supabase identity и guest session (`lib/guest/guest-session.ts:52-74`). Массовые запросы могут расходовать Rapira/Supabase/server quotas и плодить anonymous users.

**Нужно:** backend/edge rate limit по IP и guest session, короткое кэширование/coalescing preview, ограничение создания anonymous identities и наблюдаемость provider failures. До этого guest feature должен оставаться выключенным вне контролируемого staging.

### P2-3. Admin-зона вызывает Client API и ломает regression suite

Effect в `components/layout/app-shell.tsx:126-138` запускает `readClientAccessStatus()` не только в Client zone. В Admin-сессии `/api/client/access` закономерно возвращает 403, а до входа — 401. Trace полного теста показывает именно эти запросы; из-за них Admin browser error assertion упал.

Это не обход роли — API корректно закрывается, — но нарушает разделение зон, создаёт лишние запросы/ошибки и оставляет full E2E красным.

**Нужно:** выполнять legacy Client probe только в Client zone и не использовать отказ Client API как фоновую проверку в Admin/Merchant/Support UI.

### P3-1. Supabase CLI temp metadata не исключена из Git

`.gitignore` не содержит `supabase/.temp/`, поэтому восемь файлов CLI отображаются как untracked. В них нет найденного пароля, но есть linked-project/infrastructure metadata и pooler endpoint metadata; права файлов `0644`.

**Нужно:** добавить `supabase/.temp/` в ignore и убедиться, что каталог не попадает в release commit.

### P3-2. Документация и DB-validation отстают от фактической работы

`docs/AUTH_V1_STAGING_VALIDATION_2026-08-09.md` всё ещё фиксирует Email как `BLOCKED`, хотя в текущем диалоге сообщено об успешном получении OTP и TOTP. Этот ручной PASS не оформлен как воспроизводимый staging evidence с wrong/expired/replay/resend/rate-limit проверками.

`tests/auth-v1-db-security.sql` прямо рассчитан только на migrations `001–011`; DB security suite для Phone/Guest migration `012` отсутствует. Реальное применение `012` к изолированной или staging DB в этом аудите не выполнялось.

**Нужно:** после повторного provider test обновить один канонический staging verdict и добавить runtime SQL/HTTP validation для `012`.

### P3-3. Release gates и maintenance warnings не полностью чистые

`npm run format:check` не прошёл: Prettier сообщает 16 файлов. Build при этом проходит, но Next.js предупреждает о неверно выведенном workspace root из-за второго lockfile выше репозитория и о deprecated `middleware` convention. Smoke tests также предупреждают об отсутствии явного module type.

**Нужно:** отдельно от бизнес-исправлений нормализовать формат только согласованного release set, задать Next/Turbopack root и позже мигрировать middleware в proxy с полным access-regression тестом.

## Что защищено хорошо

1. Feature flags Auth/Guest по умолчанию fail closed; включение требует серверной конфигурации.
2. Email/Telegram/Phone first factor не считается достаточным: защищённая session требует Supabase TOTP/AAL2.
3. Staff роли назначаются server/database-side через invite; роль нельзя подставить из формы.
4. Auth cookies HttpOnly, production cookies Secure, flow state подписан и ограничен по времени.
5. Client, Merchant, Admin и Support API повторно проверяют подписанную роль на сервере; frontend не является security boundary.
6. Расчёт суммы, курса и экономики сделки идёт на backend; guest и registered deal передают одинаковые pricing inputs.
7. Pricing snapshot и canonical payout остаются backend/database-controlled; клиент не задаёт rate, commission или Rivant hold.
8. Guest Telegram нормализуется, шифруется AES-256-GCM, не возвращается в public response и читается только внутренней AAL2 ролью с audit event.
9. Deal/status/release paths используют ограниченные действия, idempotency и database checks; service-role credential не найден в client bundle или tracked/untracked source scan.
10. `npm audit --offline --audit-level=high` сообщил `0 vulnerabilities`.

## Результаты проверок 2026-08-19

| Проверка                                     | Результат                                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `npm run typecheck`                          | PASS                                                                                                               |
| `npm run lint`                               | PASS                                                                                                               |
| `npm run test:api`                           | PASS — 56/56                                                                                                       |
| `npm run build`                              | PASS — 77 routes/pages                                                                                             |
| `npm audit --offline --audit-level=high`     | PASS — 0 vulnerabilities                                                                                           |
| `git diff --check`                           | PASS                                                                                                               |
| `npm run format:check`                       | FAIL — 16 files                                                                                                    |
| полный `npm run test:e2e -- --timeout=60000` | FAIL — 28/30 pass, 2 regressions                                                                                   |
| screenshot review                            | FAIL — mobile CTA перекрыт bottom nav; Admin screenshot визуально цел, но trace содержит лишние Client API denials |
| DB security suite для `012`                  | NOT RUN / coverage отсутствует                                                                                     |
| real Email/Telegram/Phone provider test      | NOT RUN в этом аудите                                                                                              |

Встроенный Codex Security prompt-only scan не смог инициализироваться до анализа source и не выдал scan ID. По правилам инструмента повторный запуск не выполнялся; security review сделан вручную по trust boundaries, routes, Auth, migrations, secrets, guest/pricing и role enforcement. Это ограничение нужно учитывать: внешний security report от встроенного scanner отсутствует.

## Рекомендуемый порядок завершения

1. Не commit/push/deploy текущий пакет целиком.
2. Исправить guest atomicity и добавить concurrent regression test.
3. Убрать mock Orders/Account из реального Auth v1 и сделать AML честно недоступным/демо до backend.
4. Исправить mobile CTA overlap и cross-zone Client probe; добиться 30/30 Playwright и повторить screenshot review.
5. Исправить Phone method в application + DB и проверить Phone OTP → TOTP → session до включения флагов.
6. Добавить abuse controls для public pricing/guest creation.
7. Прогнать migration `012` и новый SQL-security suite только на изолированной/staging DB.
8. Повторить реальный Email negative matrix и обновить staging verdict. Telegram оставить выключенным до real OIDC credentials; Phone — до SMS provider и исправленного AAL2.
9. Очистить release set от `supabase/.temp`, исправить форматирование, повторить lint/typecheck/build/API/full E2E/audit/diff-check.
10. Только после чистого staging verdict разделить изменения на обозримые commits и отдельно подготовить production rollout/rollback.

## Методика и ограничения

Аудит выполнен относительно commit `ffef9f6` с ручным включением всех untracked source/migration/test/docs файлов. Приоритетно проверялись security-sensitive области из `AGENTS.md`: identity, roles, deal creation, exchange rate fixation, guest contact, status transitions, admin manual control и audit logging. Для high-risk paths выполнен function-level и caller-level обзор; для остальных файлов — выборочный diff review и validation через текущие quality gates.

Production и live Supabase не запрашивались и не изменялись. Реальные SMTP/SMS/OIDC credentials, письма, rate limits внешних providers и production ENV не инспектировались. Поэтому этот документ является repository/release audit, а не production penetration test и не подтверждение live deployment.
