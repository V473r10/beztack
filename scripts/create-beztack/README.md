# create-beztack

`create-beztack` is a command-line tool to scaffold a new [Beztack](https://github.com/V473r10/beztack) project: a TypeScript starter for B2B SaaS, with billing, organizations, a Vite + React app and a Nitro API in one Nx monorepo. It runs `beztack create`, from the [`beztack`](https://www.npmjs.com/package/beztack) CLI.

## Prerequisites

- [Node.js](https://nodejs.org/) 22
- [pnpm](https://pnpm.io/) 11
- A [PostgreSQL](https://www.postgresql.org/) database

## Usage

```bash
pnpm create beztack
```

Or with `npx`, which also needs pnpm installed:

```bash
npx create-beztack
```

It asks for:

- **Project name** and **description**
- **Default currency** (ISO 4217, such as `USD`) and **default locale** (BCP 47, such as `en-US`)
- **Initialize Git repository?**
- **Install dependencies?**
- **Configure optional modules now?**: choose which modules to keep, and the payment provider

To answer with flags instead, use `pnpm dlx beztack create`: see [its README](https://www.npmjs.com/package/beztack).

## Project setup

### 1. Create the `.env` files, one per app

```bash
cd my-beztack-app
cp apps/api/.env.example apps/api/.env
cp apps/ui/.env.example apps/ui/.env
cp apps/docs/.env.example apps/docs/.env
```

If you chose not to install dependencies nor configure modules, run `pnpm install` too.

### 2. Edit `apps/api/.env`

- `DATABASE_URL`: the connection string of your PostgreSQL database
- `BETTER_AUTH_SECRET`: a secret of your own, such as the output of `openssl rand -base64 32`

These are enough to sign up. Payments and email stay off until you replace their example credentials, and `pnpm dev` names the missing ones. A build and a production server need the real ones.

### 3. Create the database tables

```bash
pnpm db:migrate
```

### 4. Start the development servers

```bash
pnpm dev
```

This starts the UI (port 5173), the API (3000) and the docs (3002).

## Development

To work on `create-beztack` itself:

```bash
# Install dependencies
pnpm install

# Build the script
pnpm run build

# Run locally
pnpm run start

# Run tests
pnpm run test
```

## License

MIT
