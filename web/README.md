# School Office: React version

**Live site:** https://school-office-web.msachaljawad.workers.dev/

A React version of School Office, with Supabase as the database. It has every screen of the original app:

- **Dashboard**: today at a glance (attendance, fees, salaries, birthdays), fees due, a 6-month chart, recent activity, backup reminder
- **Students**: an editable spreadsheet (type in cells, paste from Excel, auto-save), Excel/CSV import and export, blank template, add/set fee items, ID cards, year-end promotion; a full profile with photo, instalment plans, certificates (leaving, character, fee clearance, bonafide, in English or Urdu), ID card and fee statement
- **Challans**: print fee challans (3 copies per A4 page, optional Urdu labels, late fine, advance credit) and record them in Finance
- **Attendance**: students by class, staff, holidays, WhatsApp to absent students' parents, printable monthly register
- **Exams**: create exams, marks entry, results with positions and grades, result sheet, result cards, results on WhatsApp, subjects and grades
- **Finance**: overview with chart and monthly report, fee collection (receive with late fine, receipts, WhatsApp receipts and reminders, statements, mark as paid, carry dues to arrears, Excel export), daily cash closing, expenses (with Excel import/export)
- **Payroll**: salary sheet, payslips, staff, advances, deductions from staff attendance, staff ID cards
- **Setup**: school and bank details, logo, challan settings, fee items, fee structure by class, when each fee is charged, concessions, WhatsApp messages, receipt numbers, PIN lock, backups and the change log
- **Register and sign in** with Supabase Auth (optional email confirmation); the first account becomes the owner
- **PIN lock**: the same PIN as the original app; locks the screen, auto-locks, and protects Finance, Payroll and backups
- **Backups**: download a backup file and restore it (same format as the original app, so it works in both)

## Course requirements

| Requirement | Where |
|---|---|
| React JS | `src/`, built with Vite |
| React Router | `src/App.jsx`: `/login`, `/register`, `/`, `/students`, `/students/new`, `/students/:id`, `/challans`, `/attendance/:tab`, `/exams/:tab`, `/finance/:tab`, `/payroll/:tab`, `/setup/:tab`, `/import`, and a 404 page |
| CSS3 | `src/styles.css` (grid, flexbox, media queries, animations) |
| Fetch API / REST API integration | `src/lib/api.js` and `src/lib/docs.js` call Supabase's REST and Auth APIs with `fetch()` |
| Database connectivity | Supabase (PostgreSQL), set up by `supabase/course-setup.sql` |
| User authentication | `src/pages/Auth.jsx`, `src/context/AuthContext.jsx` |
| CRUD operations | Students, fee records and payments, expenses, staff, salary sheets, advances, exams and marks, concessions, fee items |
| Form validation | Every form: required fields, email, phone, password rules, dates, amounts, duplicate roll numbers and fee months |
| Navigation routing | React Router with protected pages |
| Error handling | Error boundary, friendly API errors, offline banner, retry buttons, 404 page |
| Responsive design | Works on phones: menu button, tables turn into cards |
| Optional: charts | Dashboard and Finance charts |
| Optional: email verification | Turn on "Confirm email" in Supabase |
| Optional: file uploading | Excel/CSV import, photos, logo, backup restore |

## 1. Set up the database (one time)

Use a **new** Supabase project for this version, not the school's live one.

1. On supabase.com, click **New project** (free plan).
2. Open **SQL Editor > New query**, paste all of `supabase/course-setup.sql` and press **Run**.
3. Open **Authentication > Sign In / Providers** and make sure **Allow new users to sign up** is **on**.
   - Optional: turn on **Confirm email** to send a verification link when someone registers.
   - If you turn it on, open **Authentication > URL Configuration** and add your site address (for example `https://school-office-web.msachaljawad.workers.dev`) and `http://localhost:5173` under **Redirect URLs**.
4. Find the **Project URL** and the **publishable key** under **Project Settings > API Keys**. Never use the secret key.

The **first account registered** in the app becomes the owner. Anyone who registers later sees "Waiting for approval" until the owner runs this in the SQL Editor:

```sql
insert into public.members (email) values ('teacher@example.com') on conflict do nothing;
```

## 2. Run it on your computer

You need Node.js 20.19 or newer.

```bash
cd web
cp .env.example .env.local      # then put your Project URL and publishable key in .env.local
npm install
npm run dev                     # open http://localhost:5173
```

After `npm install`, commit the new `package-lock.json` file. It makes every Cloudflare build use exactly the same package versions.

To load real data, open **Import backup** and choose a backup file made with the original app's **Back up** button.

## 3. Put it online with Cloudflare

Create a **second, separate** Cloudflare project for this version, connected to the same GitHub repository. The school's existing project stays exactly as it is.

**Cloudflare Pages:**

| Setting | Value |
|---|---|
| Production branch | `react-version` (or `main` later, when you are ready) |
| Root directory | `web` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Environment variables | `SUPABASE_URL` and `SUPABASE_KEY` (from the new Supabase project) |

Pages sends links like `/students` to the app automatically, so refreshing any page works.

**Cloudflare Workers (the same way the live app is deployed):** set the root directory to `web`, the build command to `npm run build` and the deploy command to `npx wrangler deploy`, then add the same two variables. `web/wrangler.jsonc` already tells Cloudflare to send every page link to the app.

## Keeping the live school site safe

- **The live build ignores this folder.** The original app's `build.js` copies only `index.html`, `manifest.json`, `sw.js`, `css`, `js` and `icons` into `dist`. Adding or changing files in `web/` cannot change what the school sees.
- **Separate Cloudflare project, separate Supabase project.** The new site has its own address and its own database, so testing can never touch the school's records.
- **Work on a branch.** Push changes to the `react-version` branch. When you push to `main`, only the original app is rebuilt, and its output is identical.
- **Optional:** in the live Cloudflare project's build settings, add `web/*` to the **Build watch paths exclude** list, so pushes that only touch `web/` do not rebuild the live site at all.

## Working with the original app's data

Records are stored in the same `docs` table, in the same format, as the original app:

- `student`, `feerec` (fee records and payments), `att` (attendance, one record per day and class: `2026-12-08|5`), `settings`, `cfg`, `log`, `plan`
- `staff`, `payroll` (one record per month: `2026-12`), `advance`, `expense` (salaries and advances paid are also expenses, linked the same way as the original), `satt` (staff attendance)
- `exam`, `marks` (one record per exam and class: `<examId>|5`), `cert`, `photo`
- Editing a record starts from the newest saved copy and changes only the fields shown on screen. Everything else (photos, fee calendar, sibling data, and so on) is kept.
- Deleting writes a deletion marker, which is how the original app shares deletions between computers.
- Receipt numbers continue the original app's numbering (`settings.receiptNext`).
- Actions are written to the change log, so they appear in the original app under **Setup > Change Log**.

This version now has every screen of the original, so the school could later point it at its live database. **Before doing that, test it with a copy of the school's data (Import backup) for a few weeks, and always make a backup first.** The one thing it does not do is work offline: it needs the internet, while the original keeps working without it.

## Project structure

```
web/
  index.html               page shell
  vite.config.js           build settings, reads SUPABASE_URL / SUPABASE_KEY
  wrangler.jsonc           Cloudflare Workers settings
  supabase/course-setup.sql
  src/
    main.jsx               starts React
    App.jsx                all routes
    styles.css
    lib/api.js             fetch() calls to Supabase Auth and REST
    lib/docs.js            read and write school records
    lib/school.js          fee rules, dates, validation helpers
    context/AuthContext.jsx
    components/            layout, error boundary, alerts, pop-ups
    lib/fees.js            this month's fee and challan lines (same rules as the original)
    lib/finance.js, lib/exams.js, lib/students.js   finance, results, import and promotion rules
    lib/excel.js           reads and writes .xlsx / .csv files without any library
    pages/                 Auth, Dashboard, Students, StudentForm, Challans, Attendance, Exams, Finance, FeeCollection,
                           Payroll, Setup, Security, ImportBackup, NotFound
```
