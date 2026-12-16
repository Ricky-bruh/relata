# Relata

**Chen-notation E-R diagrams for [Obsidian](https://obsidian.md), written as text.**

Write entities and relationships in a ```` ```er ```` code block and Relata draws the diagram: rectangles, diamonds, lollipop attributes and `(min,max)` cardinalities, the notation used in most database textbooks (Atzeni et al.). It then turns the same block into the relational schema and SQL.

![A diagram with a weak entity, a generalization, composite and multivalued attributes](docs/diagram.png)

- **Live preview** in a side panel while you type
- **Weak entities, generalizations (isa), composite and multivalued attributes**
- **Restructuring**: N:N relationships become associative entities
- The **logical schema** as table cards (PK / FK rows, orthogonal 1–N connectors) or as text
- **SQL export** (`CREATE TABLE`, with types guessed from names) and **SQL import** back into a diagram
- **Hover highlighting**, **SVG / PNG export**, light and dark themes, and a settings tab

![The restructured diagram and the table view of the same schema](docs/restructure-and-tables.png)

## Install

Relata isn't in Obsidian's community plugin list yet. Until then, install it one of these two ways:

- **With [BRAT](https://github.com/TfTHacker/obsidian42-brat)**: install BRAT, run **BRAT: Add a beta plugin for testing**, enter `Ricky-bruh/relata`, then enable **Relata** in **Settings → Community plugins**. BRAT keeps it up to date.
- **By hand**: download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/Ricky-bruh/relata/releases/latest) into `<your-vault>/.obsidian/plugins/relata/`, then enable **Relata** in **Settings → Community plugins** (turn off Restricted mode first if it's on).

## Usage

Write a code block with the language `er`:

````
```er
entity Autore: *ID_Autore, Cognome VARCHAR(50), Nome
entity Libro: *ID_Titolo, Titolo, Prezzo DECIMAL(8,2)
entity CasaEd "Casa editrice": *ID_CasaEd, Ragione_Sociale

Autore (1,N) Scrive (1,N) Libro
Libro (1,1) Pubblica "Pubblicato da" (1,N) CasaEd

show schema
```
````

### Live preview

Click the **network icon** in the left ribbon, or run **Relata: Open live preview** from the command palette. A panel opens on the right and redraws the `er` block under your cursor as you type. When the cursor leaves the block, the panel keeps showing the last diagram.

### Commands

| Command | What it does |
|---|---|
| **Open live preview** | Opens the side panel |
| **Insert ER diagram template** | Inserts a starter block with examples of every construct |
| **Import SQL as ER diagram** | Inside a ```` ```sql ```` block (or with SQL selected): replaces it with an `er` block. Elsewhere with nothing selected: opens a box to paste SQL into |
| **Copy SQL of the ER block at the cursor** | Copies the `CREATE TABLE` statements (only shown when the cursor is in a block) |

### Syntax

| Line | Meaning |
|---|---|
| `entity Name: attr1, attr2` | Entity with attributes |
| `*attr` | Identifier (primary key), drawn as a filled dot. Several `*` = composite key |
| `attr VARCHAR(50)` | Attribute with an SQL type (used by the SQL export) |
| `Indirizzo{Via, Civico, CAP}` | Composite attribute |
| `Telefono (0,N)` / `Email (0,1)` | Multivalued / optional attribute (cardinality shown in the label) |
| `entity Name "Label with spaces": …` | Custom label shown in the box |
| `entity Name @col,row: …` | Pin the entity to a grid cell (e.g. `@0,0`, `@1,0`, `@0,1`) |
| `weak Esame by Studente: *Numero, Voto` | Weak entity (double rectangle), identified by Studente |
| `isa Persona: Studente, Docente (t,e)` | Generalization. `t`/`p` = total/partial, `e`/`s` (or `o`) = exclusive/overlapping. Default `(p,e)` |
| `assoc Name: …` | Entity drawn highlighted as an associative entity |
| `A (min,max) Rel (min,max) B` | Relationship between A and B |
| `A (…) Rel "Label" (…) B: attr` | Relationship with a custom label and its own attributes |
| `A (0,N) Rel (0,1) A` | Recursive relationship (same entity on both sides) |
| `# …` or `// …` | Comment |

A weak entity needs a relationship with its owner where it has `(1,1)`, e.g. `Esame (1,1) Sostiene (0,N) Studente`. That relationship is drawn as a **double diamond**. A total generalization has a **filled arrow** and a partial one a **hollow arrow**, with `(t,e)` written next to it.

### Options (one per line, anywhere in the block)

| Option | Effect |
|---|---|
| `restructure` | Replace each N:N relationship with an associative entity `A_B`: `A (…) Partecipa (1,1) A_B (1,1) Riguarda (…) B` |
| `show tables` | Draw the logical schema as table cards under the diagram |
| `show schema` | Write the logical schema as text under the diagram |
| `show sql` | Show the `CREATE TABLE` statements under the diagram |
| `tables only` / `schema only` / `sql only` | Show only that view, without the E-R diagram |
| `attributes off` / `attributes on` | Hide or show attribute lollipops |
| `uppercase off` / `uppercase on` | Entity names as written, or in CAPITALS |
| `direction right` | Lay simple chains out left-to-right (default: top-to-bottom) |
| `theme dark` / `theme light` | Fixed colours. Default `auto` follows your Obsidian theme, and exports match the current theme |
| `isa split` / `isa up` / `isa down` | How generalizations become tables (see below) |

Cardinalities are written **next to the entity they belong to**, the way school textbooks do it: `Libro (1,1) Pubblica (1,N) CasaEd` means *each book is published by exactly one publisher, each publisher publishes one or more books*. `N`, `n`, `M` and `*` all mean "many". Underscores in names are shown as spaces (`Svolto_in` → "Svolto in").

### Settings

**Settings → Relata** sets the defaults for every block. A block's own options still win.

- Theme, direction, capitals, attributes on/off, isa strategy
- The two relationship names used by `restructure` (default *Partecipa* / *Riguarda*)
- SQL: dialect (MySQL, PostgreSQL, SQLite, standard), whether to guess types from names, default type, and the label given to relationships created by SQL import (default *Ha*)
- Hover highlight on/off, and whether to show the buttons under diagrams

### Layout

- Simple chains (A – B – C) are laid out in a straight column (or row with `direction right`).
- Anything more complex uses an automatic force-directed layout. It tries several arrangements and keeps the one with the fewest crossings. Children of a generalization are placed below their parent.
- If you don't like the result, give **every** entity an `@col,row` position for full control (e.g. `@0,0`, `@1,0`, `@1,1`).

### Relational schema rules

- Each entity becomes a table, and `*` attributes form its primary key.
- **1:N**: the entity on the `(…,1)` side gets the other entity's key as a foreign key (NOT NULL when its min is 1), plus any relationship attributes.
- **N:N**: a new table named `A_B` (e.g. `Autori_Titoli`; recursive ones use the relationship name), with a composite primary key made of both keys (each also a foreign key) plus the relationship attributes.
- **1:1**: the foreign key goes on the side with mandatory participation (`min 1`) and is UNIQUE.
- **Weak entity**: its own `*` attributes plus the owner's key form the primary key.
- **Composite attribute**: one column per component (`Via`, `Civico`, `CAP`).
- **Multivalued attribute** `(x,N)`: its own table `Entity_Attr` with the entity's key and the value.
- **Generalization**:
  - `isa split` (default): every entity gets a table; each child's primary key is the parent's key, also a foreign key to the parent.
  - `isa up`: one table for the parent with all the children's attributes, plus a `Tipo` column (or one `E_Child` flag per child if overlapping). Relationships of the children point at the parent.
  - `isa down`: only the children's tables, each with the parent's attributes. This only works for total generalizations; partial ones fall back to `split`.

In the rendered schema, primary keys are underlined and foreign keys are in italics. Hover a foreign key to see the table it references.

### SQL export

**Copy SQL** (under any diagram), `show sql`, or the **Copy SQL** command produce statements like:

```sql
CREATE TABLE Titoli (
  ID_Titolo INT NOT NULL,
  Titolo    VARCHAR(100),
  Prezzo    DECIMAL(8,2),
  ID_CasaEd INT NOT NULL,
  PRIMARY KEY (ID_Titolo),
  FOREIGN KEY (ID_CasaEd) REFERENCES Case_Editrici (ID_CasaEd)
);
```

- **Types**: a type written in the diagram always wins. Otherwise, with type guessing on, `ID_…` → INT, `Prezzo`/`Costo` → DECIMAL(10,2), `Data…` → DATE, `CF` → CHAR(16), `CAP` → CHAR(5), `Email` → VARCHAR(100)… Anything else gets the default type. Foreign keys take the type of the column they point to.
- Referenced tables are created first. Circular foreign keys are added at the end with `ALTER TABLE … ADD CONSTRAINT`.

### SQL import

Put the cursor inside a ```` ```sql ```` block (or select `CREATE TABLE` statements) and run **Import SQL as ER diagram**: the whole block, fences included, is replaced by an `er` block. Run it outside any code block with nothing selected to paste SQL into a box instead. It understands inline and table-level `PRIMARY KEY` / `REFERENCES` / `FOREIGN KEY`, `NOT NULL`, `UNIQUE`, `ALTER TABLE … ADD FOREIGN KEY`, quoted names and comments, and it recognises these patterns:

| In SQL | Becomes |
|---|---|
| Table with a primary key | `entity` (types kept) |
| Foreign key column | relationship `(0,1)` or `(1,1)` (NOT NULL) to `(0,N)`, or `(0,1)` if UNIQUE |
| Primary key made of two foreign keys | N:N relationship (other columns become its attributes) |
| Primary key = a foreign key to another table's key | `isa` child |
| Primary key = own columns + a foreign key | `weak` entity |
| `Entity_Attr` table with only key columns | multivalued attribute `Attr (0,N)` |

SQL has no relationship names, so new relationships are called `R1`, `R2`… with the label from the settings ("Ha"), and the minimum cardinalities on the referenced side are guesses. Rename them and check the cardinalities afterwards.

### Buttons (hover a figure)

- **Copy SVG** copies that figure as SVG to the clipboard.
- **Save SVG** / **Save PNG** save it into your attachments folder (PNG at 2× resolution).
- **Copy SQL** copies the `CREATE TABLE` statements.
- **Copy schema** (on the text schema) copies it as plain text, e.g. `Titoli (ID_Titolo [PK], Titolo, ID_CasaEd [FK -> Case_Editrici])`.

Exports use the dark palette when Obsidian is in dark mode and the light one otherwise; `theme light` forces the light one, which is best for printing. The buttons are hidden when you export the note to PDF.

## Build from source

```
npm install
npm run build        # type-checks and writes main.js
npm run dev          # rebuilds on change
npm test             # 111 automated tests (vitest)
npm run lint         # Obsidian's official lint rules (eslint-plugin-obsidianmd)
npm run test:smoke   # builds, then runs main.js against a stub of Obsidian's API
```

`tests/Relata - manual test.md` is a note to open inside Obsidian. It has one block per feature, each with a checklist of what you should see.

Source layout:

```
relata/
├── manifest.json
├── package.json
├── tsconfig.json
├── esbuild.config.mjs
├── vitest.config.ts
├── versions.json        # plugin version -> minimum Obsidian version
├── LICENSE
├── .github/workflows/   # tests on every push; a release for every new version
├── docs/                # README screenshots
├── styles.css
├── README.md
├── src/
│   ├── main.ts          # plugin entry: code block processor, commands, live preview wiring
│   ├── view.ts          # renders one er block (figures, buttons, schema, SQL)
│   ├── preview-view.ts  # live preview side panel
│   ├── settings.ts      # settings tab and defaults
│   ├── import-modal.ts  # "paste SQL" box
│   ├── blocks.ts        # finds er blocks in a note (for the preview and commands)
│   ├── parser.ts        # er text -> Diagram
│   ├── layout.ts        # positions: chain / grid / force-directed, attributes, isa, cardinalities
│   ├── render.ts        # Layout -> SVG string
│   ├── hover.ts         # hover highlighting
│   ├── theme.ts         # colour palettes (Obsidian theme / dark / light)
│   ├── restructure.ts   # N:N -> associative entity
│   ├── schema.ts        # Diagram -> relational schema
│   ├── sql.ts           # schema -> CREATE TABLE, and SQL -> er block
│   └── tables.ts        # relational schema -> table-card diagram with orthogonal routing
└── tests/
    ├── er.test.ts                    # parser, schema, layout, SVG, table view (61 tests)
    ├── features.test.ts              # new constructs, SQL export/import, hover, blocks (50 tests)
    ├── smoke/                        # runs the built plugin against an Obsidian stub (25 checks)
    └── Relata - manual test.md       # checklist note for testing inside Obsidian
```

## Releasing

Bump `version` in `manifest.json` and `package.json`, add it to `versions.json`, and push to `main`. The **Release** workflow runs the tests, builds `main.js` and publishes a GitHub release (and tag) for that version with the three files Obsidian needs. It skips versions that are already released, and can also be run by hand from the **Actions** tab.

## License

[MIT](LICENSE)

