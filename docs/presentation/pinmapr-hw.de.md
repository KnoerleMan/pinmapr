---
marp: true
lang: de
title: pinmapr – Pinplanung für Mikrocontroller-Boards
description: Vorstellung von pinmapr für Hardware-Entwickler
paginate: true
size: 16:9
style: |
  section {
    font-family: 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
    font-size: 27px;
    color: #1f2328;
    background: #ffffff;
    padding: 48px 64px 56px;
    justify-content: flex-start;
  }
  h1 { color: #1f3a5f; font-size: 42px; margin: 0 0 18px; }
  h2 { color: #0969da; font-size: 18px; letter-spacing: 2px; text-transform: uppercase; margin: 0 0 4px; }
  strong { color: #1f3a5f; }
  code { font-family: Consolas, 'DejaVu Sans Mono', Menlo, monospace; background: #f6f8fa; color: #1f2328; border-radius: 4px; }
  pre { font-size: 19px; line-height: 1.4; border-radius: 8px; border: 1px solid #d0d7de; }
  pre code { background: transparent; }
  table { font-size: 21px; border-collapse: collapse; }
  th { background: #f6f8fa; color: #1f3a5f; }
  li { margin: 4px 0; }
  img { background: transparent; }
  section::after { color: #8c959f; font-size: 16px; }
  section.lead { background: #1f3a5f; color: #d8e2ee; justify-content: center; }
  section.lead h1 { color: #ffffff; font-size: 68px; margin-bottom: 8px; }
  section.lead h2 { color: #9ecbff; font-size: 22px; }
  section.lead strong { color: #ffffff; }
  section.lead code { background: #2c4a72; color: #ffffff; }
  section.lead::after { color: #9ecbff; }
  section.tight { font-size: 23px; }
  section.tight h1 { margin-bottom: 10px; }
  section.tight pre { font-size: 16.5px; line-height: 1.35; }
footer: pinmapr
---

<!-- _class: lead -->
<!-- _paginate: false -->
<!-- _footer: '' -->

![bg right:52% fit](../images/editor-package.png)

## Pinplanung für Mikrocontroller-Boards

# pinmapr

**Eine YAML-Datei pro Board, in git.**
Geprüft beim Tippen, gegen die Pin-Daten des Herstellers.
Firmware-Header und Pinliste werden daraus erzeugt.

<!--
Ziel der nächsten 20 Minuten: zeigen, wie wir die Pinbelegung künftig planen könnten, und Feedback einsammeln.
Schwerpunkt ist die Arbeit im VS Code und in der Board-Datei. Die Firmware-Seite kommt nur kurz am Ende.
-->

---

## Ausgangslage

# Wie planen wir Pins heute?

- Die Pinliste ist ein **Excel-Sheet**. Wer hat wann was geändert, und warum?
- Falsche Alternate Function, doppelt belegter Pin, I2C als Push-Pull:
  fällt oft erst **beim Bring-up** auf.
- „Welche Pins können `USART2_TX`?“ heißt: **Datenblatt durchsuchen**.
- Jemand tippt die Pinliste **von Hand** in einen Header ab.
- Der Startzustand der Ausgänge ist nirgends festgelegt.

<!--
Frage ans Publikum: Wer hat schon einmal eine Platine wegen eines Pin-Fehlers umbauen oder patchen müssen?
-->

---

## Die Idee

# Eine Datei, eine Wahrheit

![w:1120](../images/workflow.svg)

<!--
Die Board-Datei ist die eine Quelle. HW pflegt sie, FW nutzt sie.
Die Prüfung läuft gegen die Pin-Daten von ST. Code, Pinliste und CI hängen an derselben Datei.
-->

---

<!-- _class: tight -->

## Die Board-Datei

# Lesbar, prüfbar, versioniert

```yaml
# Sensor board, rev B: pin plan for the STM32H743 in LQFP144.
schema: pinmapr/board-1
board: { name: sensorboard, revision: B, designator: U1 }
device: { part: STM32H743ZITx, pack: stm32h7@2026.12.0, integrity: sha256:c3c5… }
defaults: { pull: none, speed: low, output: push-pull }

reserved:
  PA13: SWD debug (SWDIO)
  PH0: HSE crystal

groups:
  sensor_i2c:
    peripheral: I2C1
    note: External 2k2 pull-ups on the board
    signals:
      scl: { pin: PB8, function: I2C1_SCL, output: open-drain }
      sda: { pin: PB9, function: I2C1_SDA, output: open-drain }
  ui:
    signals:
      led_status: { pin: PE1, function: GPIO_Output, init: low }
```

<!--
Gruppen fassen zusammen, was zusammengehört, meist eine Peripherie-Instanz.
Jedes Signal hat einen logischen Namen, einen Pin und eine Funktion. Mehr muss nicht drinstehen.
-->

---

## Die Board-Datei

# Was sie für uns erledigt

- **Keine AF-Nummern** von Hand: sie kommen aus den Herstellerdaten.
- **Kommentare und Reihenfolge bleiben erhalten**, auch nach Änderungen im visuellen Editor.
- Jeder Ausgang braucht **`init: low` oder `init: high`**. Es gibt keinen Default.
- **`TODO`** für offene Entscheidungen. Sie bleiben als Warnung sichtbar, bis sie geklärt sind.
- **Reservierte Pins** mit Begründung: Debug, Quarz, Testpunkte.
- **Ausnahmen mit Begründung** direkt am Pin statt „Regel global aus“:
  `ignore: { system-pin: SWD is not used on this board }`

---

## VS Code: Text-Editor

# Fehler beim Tippen, nicht beim Bring-up

![h:470](../images/yaml-quickfix.svg)

<!--
Konflikt PA9: zwei Signale auf demselben Pin. Ctrl+. bietet freie Pins an, die dieselbe Funktion können.
Die Meldungen sind exakt die, die pinmapr ausgibt.
-->

---

## VS Code: Text-Editor

# Was kann dieser Pin?

![h:480](../images/yaml-hover.svg)

<!--
Hover über einen Pin: Gehäuseposition, I/O-Struktur, 5-V-Toleranz und alle Funktionen mit AF-Nummer.
Dazu, ob die Funktion schon anderswo belegt ist. Das spart den Blick ins Datenblatt.
-->

---

## VS Code: Visueller Editor

# Alle Signale auf einen Blick

![bg right:58% fit](../images/editor-table.png)

- Signale **nach Funktion gruppiert**
- Pin, Funktion, AF, Pull, Speed, Output, `init` und Notiz in einer Tabelle
- Klick auf ein Signal öffnet den **Inspector**: die Dropdowns bieten nur **gültige** Pins und Werte an
- Text- und visueller Editor bearbeiten **dieselbe Datei**

---

## VS Code: Visueller Editor

# „Wo kann `USART2_TX` hin?“

![h:420](../images/editor-search.png)

Die Signalsuche zeigt jeden möglichen Pin mit AF-Nummer und ob er frei ist. Ein Klick weist zu.

---

## VS Code: Visueller Editor

# Ein ganzes Peripheral in einem Schritt

![h:420](../images/editor-peripheral.png)

`spi2` tippen: freie Pins für SCK, MISO und MOSI, nahe beieinander am Gehäuse.

---

## VS Code: Package-Ansicht

# Das Gehäuse als Plan

![bg right:58% fit](../images/editor-package-pin.png)

- Pins **farbig nach Status**: belegt, Konflikt, reserviert, frei
- **Drag & Drop** verschiebt ein Signal. Gültige Ziele leuchten auf.
- Klick auf einen freien Pin zeigt **alles, was er kann**
- Pins **reservieren**, z. B. für Testpunkte
- LQFP und BGA, mit Zoom

---

<!-- _class: tight -->

## Regeln

# Was pinmapr prüft

| Fehler | Warnungen |
| --- | --- |
| Pin doppelt belegt | Debug- oder Quarz-Pin wird umgewidmet |
| Funktion gibt es auf diesem Pin nicht | I2C-Leitung als Push-Pull |
| Pin gibt es im Gehäuse nicht | Peripheral unvollständig (z. B. SPI ohne SCK) |
| Signal auf reserviertem Pin | `TODO` noch offen |
| 5-V-Netz auf nicht 5-V-tolerantem Pin | Name verstößt gegen Konvention |
| Ausgang ohne `init` | |
| Signal gehört zu einer anderen Peripherie-Instanz | |
| Gerätedaten fehlen oder wurden verändert | |

Jede Meldung zeigt auf Zeile und Spalte. **Ctrl+.** bietet die passenden Quick Fixes an.
Schweregrade sind pro Projekt einstellbar.

---

## Regeln

# Ausgänge brauchen einen Startzustand

![w:1000](../images/yaml-init.svg)

Ein falscher Default-Pegel kann eine Last einschalten, einen Chip selektieren oder ein
Peripheral im Reset halten. Deshalb gibt es **keinen Default**.

---

## Zusammenarbeit

# Review wie bei Code

```diff
   debug_uart:
     peripheral: USART1
     signals:
       tx: { pin: PA9, function: USART1_TX }
-      rx: { pin: PA10, function: USART1_RX, pull: up }
+      rx: { pin: PB7, function: USART1_RX, pull: up }
```

- Eine Pin-Änderung ist **eine Zeile im Pull Request**.
- Kommentieren, freigeben, später mit `git blame` nachvollziehen.
- Die CI prüft jede Änderung automatisch.

---

## Datenbasis

# Woher kommen die Pin-Daten?

![h:390](../images/device-data.svg)

Daten von ST, ergänzt aus dem Datenblatt, mit Zephyr abgeglichen: **0 Abweichungen**.

<!--
Quelle: STM32_open_pin_data von ST (BSD-3), ergänzt um die I/O-Struktur aus dem Datenblatt DS12110.
Jedes Projekt hat eine eigene Kopie der Gerätedatei mit Prüfsumme; Änderungen nur bewusst per Upgrade Pack.
Heute: alle 16 STM32H743-Varianten in 7 Gehäusen.
Weitere STM32-Familien sind vor allem Konfiguration. Die I/O-Struktur aus dem jeweiligen Datenblatt ist die eigentliche Handarbeit.
-->

---

## Firmware

# Und die Firmware?

![bg right:45% fit](../images/pin-report.png)

- `pins.hpp`, `pins.h` und ein Pinout werden **generiert**, mit Namen aus der Board-Datei
- AF-Nummern und Ports kommen aus den Daten, nicht von Hand
- Die **CI schlägt fehl**, wenn der Header nicht zur Board-Datei passt
- **Pin-Report** als HTML, Markdown oder CSV für das HW-Review

<!--
Für die Firmware gibt es ein Kommandozeilen-Tool, eine einzelne EXE ohne Installation. Läuft in GitHub Actions und Azure Pipelines.
Für uns als HW-Entwickler reicht: Generate-Knopf im Editor.
-->

---

## Abgrenzung

# Was pinmapr nicht ist

**Kein CubeMX-Ersatz.** Kein Clock-Tree, keine Peripherie-Parameter, keine Middleware,
kein DMA oder Interrupt, keine Projektgenerierung.

pinmapr macht **eine Sache**:
welches Signal auf welchem Pin liegt, mit welchen elektrischen Einstellungen,
und den Code und die Dokumentation, die daraus folgen.

---

## Loslegen

# So startet ihr

1. **VSIX installieren**: *Extensions: Install from VSIX…*. Keine weiteren Tools nötig.
2. **pinmapr: New Board**: Familie, Bauteil und Gehäuse wählen. Board-Datei und Gerätedaten
   werden angelegt.
3. **Pins planen**: visuell oder im YAML.
4. **Generate** klicken und alles committen.

Es gibt schon eine Excel-Pinliste? Als CSV exportieren und mit `pinmapr import csv` übernehmen.

---

## Ausblick

# Stand und nächste Schritte

**Heute:** STM32H743 (16 Varianten, alle Gehäuse), VS-Code-Extension, Kommandozeilen-Tool und
CI-Beispiele.

**Als Nächstes:**
- **Abgleich mit dem Schaltplan**: Altium-Netzliste einlesen, Abweichungen zur Board-Datei melden
- Semantischer Diff zwischen Board-Revisionen
- Import von CubeMX-Projekten (`.ioc`), Bestückungsvarianten

**Später:** weitere STM32-Familien und Hersteller

---

<!-- _class: lead -->
<!-- _paginate: false -->
<!-- _footer: '' -->

## Danke

# Fragen? Feedback?

Was fehlt euch für das nächste Board?
Welche MCU sollte als Nächstes dazukommen?

`github.com/KnoerleMan/pinmapr`
