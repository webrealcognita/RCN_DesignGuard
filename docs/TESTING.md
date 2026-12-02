# Testing DesignGuard

Two kinds of testing, run in this order:

1. **Workflow testing** (drafters): is it clear and usable? Can be done now.
2. **Accuracy testing** (architecture team + a Realcognita coordinator): does it read drawings and apply rules correctly?

> **Data rule:** sample or sanitised drawings only. Remove client names, street addresses and lot numbers before a drawing goes anywhere near the app.
> **Rule libraries are fictional training data** until a named, qualified reviewer validates real ones. Rule results are not real compliance advice.

---

## 1. Set up a tester's computer (Windows)

1. Install **Python 3.11 or newer** from python.org. Tick **"Add python.exe to PATH"** during install.
2. Copy the `RCN_DesignGuard` folder to the tester's computer.
3. Double-click **`start.bat`**. The first run installs everything (a few minutes) and opens the browser.
4. If the browser doesn't open, go to **http://127.0.0.1:8765**.
5. On the sign-in screen choose **Continue to local test build**. (Microsoft sign-in is not connected yet.)

The app only runs on that computer; other people can't reach it over the network. To stop it, close the black command window.

## 2. Workflow testing (about 20 minutes)

Follow these steps and note anything confusing, slow or broken.

1. Click **Load training example** in the sidebar.
2. Go through the project tabs: **Project → Drawings → Measurements → Results → Revisions**.
3. On **Measurements**, click **Save and run assessment**.
4. On **Results**, filter by FAIL / REVIEW / VERIFY, open the **PDF report** and the **marked-up drawing**.
5. Click **Create tracked action** on a finding, then move it across the **Actions** board to Closed.
6. Change the front setback to `3.0` on Measurements and re-run. Check the result changes as you'd expect.
7. Try **New assessment** with one of your own sanitised PDFs.
8. Try the same steps in **dark mode** (moon button, top right) and on a narrow window.

### How to report an issue

For each issue send:

| Field | Example |
|---|---|
| Page / tab | Results |
| What you did | Filtered to VERIFY, clicked the PDF report |
| What you expected | Report opens |
| What happened | Blank page |
| Screenshot | (attach) |
| Severity | Blocks me / Annoying / Cosmetic |

## 3. Accuracy testing

### Architecture team

1. Open **`docs/DesignGuard_answer_key_template.xlsx`** and read the **How to fill** tab.
2. Choose 10–20 sanitised jobs: a mix of clean jobs and jobs with known problems.
3. Work out every answer **by hand**, without running DesignGuard first.
4. Send back the filled-in workbook **plus a folder with every drawing file named in the Jobs tab**.

### Realcognita coordinator

1. In the **Rule results** tab, fill in the last column (**DesignGuard rule ID**) for each row. Rule IDs are on the **Rule library** page. Rows left blank are listed but not scored.
2. Run the scorer from the project folder:
   ```
   python scripts/accuracy.py path\to\answer_key.xlsx path\to\drawings_folder
   ```
3. Read the summary it prints. It is also saved to `reports/` as Markdown, with CSV detail for reading and rules.

### Reading the report

| Line | Meaning | Target |
|---|---|---|
| **Missed breaches** | Reviewer found a breach, DesignGuard said PASS. The dangerous error. | **0** |
| Breaches caught | Breaches DesignGuard flagged (FAIL or REVIEW) | As high as possible |
| False alarms | Flagged something the reviewer says is fine | Low |
| Needs evidence | DesignGuard said VERIFY (couldn't find or trust the value) | Falls as drawing reading improves |
| Values read correctly | Measurements that match the reviewer's (within 0.5% or 0.01) | As high as possible |
| Missed / Wrong value | Where drawing reading needs work | Low |

Until real rule libraries are validated, judge the **reading** numbers and treat the **rule** numbers as a dry run of the process.

## 4. Quality Gate

Quality Gate runs on the same server at **http://127.0.0.1:8765/qg/** (sidebar → Quality Gate). Its walkthrough is in `quality_gate/README.md`. Use only its synthetic sample files in `samples/quality_gate/`.
