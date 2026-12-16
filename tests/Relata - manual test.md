# Relata – manual test

Copy this note into your vault with the plugin enabled. Each section says what you should see. Tick the box if it does.

## 1. Basic chain (vertical)

```er
entity Autori: *ID_Autore, Cognome, Nome, Indirizzo, Città, CAP
entity Titoli: *ID_Titolo, Titolo, Tipo, Prezzo
entity Case_Editrici: *ID_CasaEd, Ragione_Sociale, Città
Autori (1,N) Scrive (1,N) Titoli
Titoli (1,1) Pubblica (0,N) Case_Editrici
```

- [ ] AUTORI, TITOLI and CASE EDITRICI are stacked top to bottom, with a diamond between each pair
- [ ] Each entity's key (ID_…) is a filled dot; the other attributes are hollow
- [ ] Cardinalities sit to the right of the lines, next to the entity they belong to
- [ ] Colours follow your Obsidian theme (switch light/dark and check again)

## 2. Restructured, no attributes (like the textbook figure)

```er
entity Autore: *ID_Autore, Cognome, Nome
entity Titolo: *ID_Titolo, Titolo, Prezzo
entity Casa_Editrice: *ID_CasaEd, Ragione_Sociale
Autore (1,N) Scrive (1,N) Titolo
Titolo (1,1) Pubblica (0,N) Casa_Editrice
restructure
attributes off
theme dark
```

- [ ] Black background, white outlines
- [ ] AUTORE (1,N) Partecipa (1,1) AUTORE_TITOLO (1,1) Riguarda (1,N) TITOLO
- [ ] AUTORE_TITOLO has a green-tinted fill
- [ ] No attribute dots anywhere

## 3. Table-card view and text schema

```er
entity Autori: *ID_Autore, Cognome, Nome, Indirizzo, Città, CAP
entity Titoli: *ID_Titolo, Titolo, Tipo, Prezzo
entity Case_Editrici: *ID_CasaEd, Ragione_Sociale, Città
Autori (1,N) Scrive (1,N) Titoli
Titoli (1,1) Pubblica (0,N) Case_Editrici
tables only
show schema
```

- [ ] No E-R diagram, only 4 table cards: Autori, Titoli, Case_Editrici, Autori_Titoli
- [ ] Rows read `PK …`, `FK ID_CasaEd`, `PK, FK ID_Autore`, `PK, FK ID_Titolo`
- [ ] Every line is horizontal/vertical, goes around the cards, and has `1` at the PK end and `N` at the FK end
- [ ] Under it, the text schema: PKs underlined, FKs in italics; hovering an FK shows `FK → table`

## 4. Complex diagram (automatic layout)

```er
entity Studente: *Matricola, Nome, Cognome
entity Corso: *Codice, Titolo, Ore
entity Docente: *CF, Nome, Cognome
entity Aula: *Numero, Piano
entity Classe: *Sezione, Anno
Studente (0,N) Iscritto (1,N) Corso: Voto
Docente (1,N) Insegna (1,1) Corso
Corso (0,N) Svolto_in (0,N) Aula
Studente (1,1) Appartiene (1,N) Classe
Docente (0,1) Coordina (0,1) Classe
Docente (0,N) Supervisiona (0,1) Docente
show tables
```

- [ ] No boxes or diamonds overlap; no cardinality labels overlap
- [ ] Supervisiona (recursive) has two parallel lines to DOCENTE, labelled (0,N) and (0,1)
- [ ] The Iscritto diamond has a hollow "Voto" attribute
- [ ] The table view has 7 cards with no crossing lines, including Studente_Corso (with Voto) and Corso_Aula

## 5. Options

```er
entity Persona: *CF, Nome
entity Citta "Città": *Nome
Persona (1,1) Nato_a (0,N) Citta
Persona (0,1) Vive_a (0,N) Citta
direction right
uppercase off
theme light
```

- [ ] Laid out left to right, white background
- [ ] Entity names are "Persona" and "Città" (not capitals)
- [ ] The two diamonds "Nato a" and "Vive a" sit side by side without overlapping

## 6. Manual positions

```er
entity A @0,0: *id
entity B @1,1: *id, x
entity C @0,1: *cod
A (1,N) R1 (1,1) B
B (0,N) R2 (0,N) C
```

- [ ] A top-left, C below A, B bottom-right

## 7. Errors

```er
entity X: *a
X (2,1) R (1,N) Y
this is nonsense
theme purple
```

- [ ] Three red messages: "min (2) is greater than max (1)", "can't understand…", "unknown value…"
- [ ] The valid parts (X, R, Y) are still drawn

## 8. Buttons and export

Hover any diagram above:

- [ ] **Copy SVG** shows a notice; pasting into a text editor gives `<svg …>`
- [ ] **Save SVG** and **Save PNG** create `er-diagram.svg` / `er-diagram.png` (or `er-tables…`) in your attachments folder, and they open correctly
- [ ] On the text schema, **Copy schema** copies lines like `Titoli (ID_Titolo [PK], …, ID_CasaEd [FK -> Case_Editrici])`
- [ ] Command palette → **Relata: Insert ER diagram template** inserts a starter block
- [ ] **Export to PDF**: diagrams are included and the buttons are not

## 9. Live preview

- [ ] Click the **network** icon in the left ribbon (or the command **Relata: Open live preview**). A panel opens on the right
- [ ] Put the cursor in block 1 above: the panel shows it, with "Relata - manual test · line …" on top
- [ ] Type a new attribute in that block, e.g. `, Email`: the panel updates within a moment, without leaving the block
- [ ] Move the cursor to plain text: the panel keeps the last diagram
- [ ] Open another note: the panel says "Put the cursor inside an ```er block…"

## 10. Weak entity, generalization, composite and multivalued attributes

```er
entity Studente: *Matricola, Nome, Indirizzo{Via, Civico, CAP}, Telefono (0,N), Email (0,1)
weak Esame by Studente: *Numero, Voto INT
Esame (1,1) Sostiene (0,N) Studente
entity Persona: *CF, Nome
isa Persona: Docente, Tecnico (t,e)
entity Docente: Materia
entity Tecnico: Laboratorio
entity Corso: *Codice, Titolo
Docente (1,N) Tiene (1,1) Corso
Studente (0,N) Segue (1,N) Corso
show tables
```

- [ ] ESAME is a double rectangle, and Sostiene is a double diamond
- [ ] DOCENTE and TECNICO hang below PERSONA, joined into one line with a **filled** arrow pointing at PERSONA, labelled `(t,e)`
- [ ] Indirizzo has a hollow circle with Via, Civico and CAP fanning out of it
- [ ] The labels read "Telefono (0,N)" and "Email (0,1)"
- [ ] Table view: Esame has `PK Numero` and `PK, FK Matricola`; Docente and Tecnico have `PK, FK CF`; there is a Studente_Telefono table; Studente has Via, Civico, CAP columns

## 11. Generalization strategies

```er
entity Persona: *CF, Nome
isa Persona: Docente, Tecnico (t,e)
entity Docente: Materia
entity Tecnico: Laboratorio
isa up
schema only
```

- [ ] Only one table: `Persona (CF, Nome, Tipo, Materia, Laboratorio)`
- [ ] Change `isa up` to `isa down`: two tables, Docente and Tecnico, each with CF and Nome
- [ ] Change `(t,e)` to `(p,e)` with `isa down`: a warning says it needs a total generalization, and you get three tables

## 12. SQL export

```er
entity Autori: *ID_Autore, Cognome VARCHAR(50), Nome
entity Titoli: *ID_Titolo, Titolo, Prezzo DECIMAL(8,2), Data_Pubblicazione
entity Case_Editrici: *ID_CasaEd, Ragione_Sociale
Autori (1,N) Scrive (1,N) Titoli
Titoli (1,1) Pubblica (0,N) Case_Editrici
show sql
```

- [ ] Under the diagram: `CREATE TABLE` statements for Autori, Case_Editrici, Titoli and Autori_Titoli (in a PDF export, all of them are printed, not cut off)
- [ ] Case_Editrici comes before Titoli, and Autori and Titoli before Autori_Titoli
- [ ] Types: `Cognome VARCHAR(50)`, `Prezzo DECIMAL(8,2)`, `ID_Autore INT`, `Data_Pubblicazione DATE`, `Nome VARCHAR(100)`
- [ ] `ID_CasaEd INT NOT NULL` in Titoli, with `FOREIGN KEY (ID_CasaEd) REFERENCES Case_Editrici (ID_CasaEd)`
- [ ] The **Copy SQL** button copies the same text. Paste it into an online SQL runner (e.g. sqliteonline.com) and run it without errors
- [ ] With the cursor in this block, the command **Copy SQL of the ER block at the cursor** does the same

## 13. SQL import

Put the cursor anywhere inside the SQL block below (or select its text) and run **Relata: Import SQL as ER diagram**:

```sql
CREATE TABLE Clienti (
  ID_Cliente INT PRIMARY KEY,
  Nome VARCHAR(50) NOT NULL
);
CREATE TABLE Prodotti (
  Codice VARCHAR(10) PRIMARY KEY,
  Prezzo DECIMAL(8,2)
);
CREATE TABLE Ordini (
  ID_Ordine INT PRIMARY KEY,
  Data DATE,
  ID_Cliente INT NOT NULL REFERENCES Clienti(ID_Cliente)
);
CREATE TABLE Ordini_Prodotti (
  ID_Ordine INT,
  Codice VARCHAR(10),
  Quantita INT,
  PRIMARY KEY (ID_Ordine, Codice),
  FOREIGN KEY (ID_Ordine) REFERENCES Ordini(ID_Ordine),
  FOREIGN KEY (Codice) REFERENCES Prodotti(Codice)
);
```

- [ ] The whole SQL block, fences included, is replaced by an `er` block with 3 entities (Clienti, Prodotti, Ordini) and no Ordini_Prodotti entity; sections 14 and 15 still look normal
- [ ] `Ordini (1,1) R1 "Ha" (0,N) Clienti` and `Ordini (0,N) R2 "Ha" (0,N) Prodotti: Quantita INT`
- [ ] It draws without errors
- [ ] Put the cursor on an empty line outside any code block and run the command again: a box opens; paste the SQL and press **Import** (or Ctrl/Cmd+Enter); the block is inserted at the cursor

## 14. Hover highlight

- [ ] In block 4, point at DOCENTE: DOCENTE, its diamonds, the entities across them and their lines stay bright; the rest fades
- [ ] Move away: everything is back to normal
- [ ] In the table view of block 10, point at Studente: its links and the tables they reach stay bright

## 15. Settings

Open **Settings → Relata**:

- [ ] Set **Theme** to Dark: the diagrams and the live preview turn black right away; blocks with `theme light` stay light
- [ ] Turn off **Show attributes**: the attribute dots disappear everywhere (put it back afterwards)
- [ ] Change the restructuring names to `A` / `B`: block 2 now reads A and B instead of Partecipa and Riguarda
- [ ] Turn off **Guess column types**: in block 12, every untyped column becomes VARCHAR(100)
- [ ] Turn off **Highlight on hover** and **Show buttons**: no highlighting and no buttons
