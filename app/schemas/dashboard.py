from datetime import date, datetime
from decimal import Decimal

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


class AttendanceDayMetrics(BaseModel):
    attendance_date: date
    recorded: int
    present: int
    late: int
    half_day: int
    attendance_rate: float | None


class AttendanceTrendMetrics(BaseModel):
    this_week: list[AttendanceDayMetrics]
    last_week: list[AttendanceDayMetrics]


class FeeCollectionMetrics(BaseModel):
    amount_due: Decimal
    amount_collected: Decimal
    collection_rate: float | None
    overdue_invoices: int
    overdue_balance: Decimal


class HomeworkPulseMetrics(BaseModel):
    active_sections: int
    sections_with_homework: int
    assignments_this_week: int
    coverage_rate: float | None


class DashboardException(BaseModel):
    id: str
    kind: str
    title: str
    detail: str
    owner: str
    status: str
    href: str | None = None
    amount: Decimal | None = None
    due_date: date | None = None


class DashboardSummary(BaseModel):
    generated_at: datetime
    display_name: str
    school_name: str
    academic_year: str | None
    students: StudentMetrics
    teachers: TeacherMetrics
    attendance: AttendanceMetrics
    teacher_attendance: TeacherAttendanceMetrics
    academics: AcademicMetrics
    attendance_trend: AttendanceTrendMetrics
    fees: FeeCollectionMetrics
    homework: HomeworkPulseMetrics
    open_exceptions: int
    exceptions: list[DashboardException]
