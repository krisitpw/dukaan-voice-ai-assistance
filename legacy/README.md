# Preserved Figma/Payload routes

`payload-app` contains the original managed Payload route group, moved out of
Next's active application tree during the authorized standalone MySQL migration.
These files are retained as references, not as a second active backend. The
original collection definitions, Payload config and generated type contracts
remain in `src` as mapping references; runtime application routes use MySQLStore.
Restoring these files requires a Figma-managed backend and a separate route/data
migration plan. Do not copy them into the active route tree while MySQL is live.
