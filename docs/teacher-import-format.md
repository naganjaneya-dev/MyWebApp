# Teacher CSV import format

In the Teacher Directory, choose **Template** to download the CSV header file, fill one teacher per row, then choose **Import CSV**. The import accepts UTF-8 comma-separated `.csv` files up to 5 MB and 1,000 teacher rows. Excel users can save the completed sheet as **CSV UTF-8 (Comma delimited)** before uploading. `.xlsx` files are not accepted.

Keep the first row as the column names in the template. Required columns are `name`, `surname`, `specialty`, `email`, and `phone`. All other columns are optional and may be left blank.

| Column | Format / example |
| --- | --- |
| `name`, `surname` | Teacher's given name and surname, e.g. `Asha`, `Raman` |
| `teacher_category` | Optional role: `Principal`, `PGT Teacher`, `TGT Teacher`, `PRT Teacher`, `Office and Admin`, or `Support Staff` |
| `specialty` | Subject or area, e.g. `Mathematics` |
| `years_of_experience` | Number from 0 to 60; decimals are allowed, e.g. `4.5` |
| `email` | Valid email address; must be unique for a teacher in this school |
| `phone` | Mobile number with country code if needed |
| `date_of_birth` | `YYYY-MM-DD`, e.g. `1988-08-21` |
| `gender` | `Male`, `Female`, `Other`, or `Prefer not to say` |
| Other optional columns | `address`, `nationality`, `state`, `mother_tongue`, `blood_group`, and `aadhaar_id` |

When editing in a spreadsheet app, set phone and Aadhaar columns to **Text** before entering values so leading zeroes are preserved.

Every row is checked before saving. If a row is invalid, the import shows its row number and validation errors, and nothing from that file is saved. Imported teachers receive an employee number and joining date automatically and are marked active.

New teacher login accounts are created automatically. The registered mobile number is used as the initial password, and the teacher must change it at first sign-in.
