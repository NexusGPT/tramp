<img src="docs/images/banner-loop.svg" alt="tramp, the open-source Ramp alternative, on iPhone, in the browser, on Mac and on Windows" width="100%">

<h1 align="center">The open-source Ramp alternative</h1>

<p align="center">
  <b>Every payment has its invoice. Every bill has its approval.</b><br>
  Your bank, your server, your code.
</p>

<p align="center">iPhone &nbsp;·&nbsp; Web &nbsp;·&nbsp; Mac &nbsp;·&nbsp; Windows &nbsp;·&nbsp; Browser extension</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-6AE6F9?style=for-the-badge&labelColor=08090C" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/TypeScript-service_and_web-6AE6F9?style=for-the-badge&labelColor=08090C" alt="TypeScript">
  <img src="https://img.shields.io/badge/Swift-iPhone-6AE6F9?style=for-the-badge&labelColor=08090C" alt="Swift">
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/pull_requests-welcome-6AE6F9?style=for-the-badge&labelColor=08090C" alt="Pull requests welcome"></a>
</p>

<p align="center">
  <a href="#run-it"><b>Run it</b></a> &nbsp;·&nbsp;
  <a href="#what-it-does"><b>What it does</b></a> &nbsp;·&nbsp;
  <a href="#tramp-and-ramp"><b>tramp and Ramp</b></a> &nbsp;·&nbsp;
  <a href="#where-it-stands"><b>Where it stands</b></a> &nbsp;·&nbsp;
  <a href="#how-it-is-built"><b>How it is built</b></a>
</p>

<br>

## Snap. Match. Approve. Pay.

<img src="docs/images/phone.jpg" alt="Four iPhone screens: a photographed invoice with 4 of 4 details matched, two details that differ, a bill waiting for approval with a new bank account, and 94% of a month matched" width="100%">

- **Snap** the invoice. tramp reads it and checks supplier, total, date and reference against the bank payment.
- **Match** to the cent. €1,731.39 never closes a €1,731.40 payment.
- **Approve** in steps. A supplier's new bank account is flagged before anyone signs.
- **Pay** from your own bank. tramp never holds your money.

## What it does

<table>
<tr><td width="200"><b>Missing invoices</b></td><td>Finds every payment without a document, then chases it: photo, mailbox search, or an email to the supplier.</td></tr>
<tr><td width="200"><b>Bills</b></td><td>Reads bills from mail, photo or file. Runs them through approval to payment.</td></tr>
<tr><td width="200"><b>Approvals</b></td><td>Steps, limits, delegates and policies. Nobody approves their own bill.</td></tr>
<tr><td width="200"><b>Expenses</b></td><td>Card payments, receipts and spending rules for the whole team.</td></tr>
<tr><td width="200"><b>Paid twice</b></td><td>Spots the same invoice paid two times and asks what to do.</td></tr>
<tr><td width="200"><b>Suppliers</b></td><td>Records, contracts, bank account checks and a supplier portal.</td></tr>
<tr><td width="200"><b>Groups</b></td><td>One company or twenty. Each person sees only the companies they work for.</td></tr>
<tr><td width="200"><b>Accounting sync</b></td><td>Odoo, QuickBooks, Exact Online and Xero connectors.</td></tr>
<tr><td width="200"><b>Sign-in and roles</b></td><td>Passkeys, SAML, SCIM, custom roles and an activity log.</td></tr>
<tr><td width="200"><b>API</b></td><td>One typed contract: 957 operations, an OpenAPI file, keys and webhooks.</td></tr>
</table>

**In build:** budgets, cash forecast, month-end close, customer invoices, purchasing, refunds, travel, AI costs and an AI spreadsheet.

<img src="docs/images/web.png" alt="The tramp web app: bills in light mode in front of bank movements in dark mode" width="100%">

## Run it

You need Node.js 24 and Postgres 17.

```bash
git clone https://github.com/NexusGPT/tramp.git && cd tramp
npm install

createdb tramp
export TRAMP_DATABASE_URL=postgres://localhost:5432/tramp
npm --workspace server run migrate
npm --workspace server run seed        # an invented group of companies, to play with

PORT=3210 TRAMP_TODAY=2026-11-17 npm --workspace server run start
```

Ask it what needs you, as Camille from the demo data:

```bash
TOKEN=$(npm --workspace server run --silent session -- camille)
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3210/v1/todo
```

- **Web app:** `npm run web`, then open http://127.0.0.1:5173
- **iPhone app:** `cd ios && xcodegen generate`, then open `Tramp.xcodeproj`
- **Your own server:** [docs/HOSTING.md](docs/HOSTING.md)

Out of the box the bank, the mail and the invoice reader are stand-ins. Nothing is paid and no mail leaves until you connect your own.

## tramp and Ramp

| | tramp | Ramp |
|---|---|---|
| Source code | Open, MIT | Closed |
| Where your data lives | Your own Postgres | Their cloud |
| Your bank | The one you already have | Connects to it |
| Company cards | No. Keep the cards you have | Yes, it issues them |
| Change how it works | Fork it | Ask them |

## Where it stands

tramp is young and moves fast. This is the state of the code in this repository.

<table>
<tr><td width="200"><b>iPhone</b></td><td>15 screens built, tested on the simulator. Not on the App Store yet.</td></tr>
<tr><td width="200"><b>Service and API</b></td><td>565 of 957 operations have their code. The others answer <code>501 not_built</code> and say what is missing.</td></tr>
<tr><td width="200"><b>Web</b></td><td>The frame and two screens are built. The others are designed.</td></tr>
<tr><td width="200"><b>Mac, Windows, browser extension</b></td><td>Designed, in build.</td></tr>
</table>

The iPhone pictures above come from the app. The web, Mac, Windows and extension pictures are the designs we build from.

## How it is built

| Folder | What is in it |
|---|---|
| [`contracts/`](contracts) | Every shape and route, once. The web and iPhone clients are generated from it. |
| [`server/`](server) | The service: one folder per area, each connector behind its own port. |
| [`ios/`](ios) | The iPhone app, in SwiftUI. |
| [`web/`](web) | The web app, in React. |
| [`journeys/`](journeys) | Whole user journeys, driven on the real app. |

**Four rules the code keeps**

1. tramp never holds money. Your bank makes the payment.
2. No supplier gets an email until a person taps Send.
3. A bill of €500 or more needs two people, unless you are the only one.
4. A company you may not see answers "not found", as if it did not exist.

## Join in

Read [CONTRIBUTING.md](CONTRIBUTING.md), pick an area that answers `501`, and open a pull request. Bugs and ideas go in [issues](https://github.com/NexusGPT/tramp/issues).

If you want finance software that belongs to the people who use it, **star the repository**.

<br>

<sub>[MIT licence](LICENSE). Fonts, icons and bank logos keep their own licences: see [NOTICE](NOTICE). tramp is an independent project. It is not affiliated with or endorsed by Ramp.</sub>
