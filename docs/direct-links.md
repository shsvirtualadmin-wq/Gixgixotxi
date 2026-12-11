# Boardly direct links

A link should open the named screen or item on direct entry, reload, and mobile. Public resources remain public; results, private account pages and staff pages keep their existing access rules.

| Destination | Stable entry point |
| --- | --- |
| Commons posts and comments | `/commons/post/:idSlug#comment-:commentId`; older dashboard and `?post=` links retain their fragment |
| Commons public feeds, subjects, and compose/saved | `/commons/trending`, `/commons/following`, `/commons/subject/:subject`, `/commons/new`, `/saved` |
| Entrance-test aggregate | `/aggregate-calculator?track=uet-ecat&route=ecat-dae`; marks never go in the URL |
| Formula and material | `/formulas/:formulaId`, `/material/:idSlug`; a recognized material chapter links to the matching MCQ page |
| Practice results and Boardly Arena results | `/test/:attemptId/result`, `/grand-line/test/:testId/result`; signed-out readers sign in before a private attempt loads |
| Own profile editor | `/profile/edit`; saving or closing returns to `/profile` |
| Student settings | `/settings/:subPage`; query parameters and fragments are retained through sign-in |

When moving a real page, use an explicit alias, not a redirect to the dashboard. Preserve query parameters and fragments, except for the parameter consumed by the alias itself. Do not put credentials, draft state, private marks, or authentication tokens in shareable links. An inaccessible or deleted target should explain why it cannot open without automatically sending the reader elsewhere.

Before releasing a new link, open it in a fresh session and reload it; for a protected link, confirm that sign-in and first-time onboarding retain the exact approved destination. Unit coverage lives in `src/tests/routeGuards.test.ts`.
