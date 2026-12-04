# Student CSV import format

In the Student Directory, choose **Template** to download the CSV header file, fill one student per row, then choose **Import CSV**. The import accepts UTF-8 comma-separated `.csv` files up to 5 MB and 1,000 student rows. Excel users can save the completed sheet as **CSV UTF-8 (Comma delimited)** before uploading. `.xlsx` files are not accepted.

Keep the first row as the column names in the template. Required columns are `name`, `surname`, `grade`, `email`, `phone`, `parent_name`, and `parent_email`. Also provide at least one of `father_contact` or `mother_contact`. All other columns are optional and may be left blank.

| Column | Format / example |
| --- | --- |
| `name`, `surname` | Student's given name and surname, e.g. `Asha`, `Raman` |
| `grade` | `LKG-A` or `Grade 10-A`; the section must be 1 to 10 letters or digits |
| `email`, `parent_email` | Valid email addresses; student email must be unique in this school |
| `phone`, `father_contact`, `mother_contact` | Mobile number with country code if needed; at least one parent contact is required |
| `parent_name` | Parent or guardian's full name |
| `date_of_birth` | `YYYY-MM-DD`, e.g. `2014-08-21` |
| `gender` | `Male`, `Female`, `Other`, or `Prefer not to say` |
| `board_of_study` | Board name; if it is `State Board`, fill `state_board` too |
| `country` | Two-letter country code, e.g. `IN` |
| `transfer_certificate` | `Yes` or `No` |
| Other optional columns | `state_board`, `religion`, `caste`, `sub_caste`, `address`, `nationality`, `state`, `pin_code`, `mother_tongue`, `blood_group`, `student_id`, `pen_id`, `appar_id`, `student_aadhaar`, `father_aadhaar`, `mother_aadhaar`, and `previous_school_name` |

When editing in a spreadsheet app, set phone, Aadhaar, and ID columns to **Text** before entering values so leading zeroes are preserved.

Every row is checked before saving. If a row is invalid, the import shows its row number and validation errors, and nothing from that file is saved. Imported students receive an admission number and are enrolled into the matching class and section for the current academic year.

New student and parent login accounts are created automatically. Their registered mobile numbers are used as initial passwords, and they must change those passwords at first sign-in.
