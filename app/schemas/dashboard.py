from datetime import date, datetime

from pydantic import BaseModel


class StudentMetrics(BaseModel):
    total: int
    active: int
    inactive: int
    transferred: int
    withdrawn: int
    added_this_month: int
    added_last_month: int


class TeacherMetrics(BaseModel):
    total: int
    active: int
    inactive: int
    on_leave: int
    left: int
    added_this_month: int
    added_last_month: int


class AttendanceMetrics(BaseModel):
    attendance_date: date
    recorded: int
    present: int
    late: int
    half_day: int
    absent: int
    excused: int
    attendance_rate: float | None


class TeacherAttendanceMetrics(BaseModel):
    attendance_date: date
    active_teachers: int
    recorded: int
    eligible: int
    present: int
    late: int
    absent: int
    on_leave: int
    not_marked: int
    attendance_rate: float | None


class AcademicClassMetrics(BaseModel):
    class_name: str
    sections: int
    students: int
    subjects: int
    teaching_assignments: int
    scheduled_exam_subjects: int


class AcademicMetrics(BaseModel):
    classes: int
    sections: int
    subjects: int
    teaching_assignments: int
    exams: int
    scheduled_exam_subjects: int
    timetable_entries: int
    class_breakdown: list[AcademicClassMetrics]


class DashboardSummary(BaseModel):
    generated_at: datetime
    display_name: str
    academic_year: str | None
    students: StudentMetrics
    teachers: TeacherMetrics
    attendance: AttendanceMetrics
    teacher_attendance: TeacherAttendanceMetrics
    academics: AcademicMetrics
