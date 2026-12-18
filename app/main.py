import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import auth
from app.api import users
from app.api import courses
from app.api import dashboard
from app.api import fees
from app.api import salaries
from app.api import students
from app.api import admissions
from app.api import teachers
from app.api import academics
from app.api import attendance
from app.api import reports
from app.api import leave_requests
from app.api import non_teaching_staff
from app.api import parent_concerns
from app.api import permissions
from app.api import marks
from app.api import notifications
from app.api import circulars_schedules
from app.api import announcements
from app.api import homework
from app.api import messages
from app.api import stationery
from app.core.database import SessionLocal, _ensure_initial_password_column

logger = logging.getLogger(__name__)


def _release_due_salary_slips() -> None:
    db = SessionLocal()
    try:
        salaries.release_due_salary_slips(db)
    except Exception:
        db.rollback()
    finally:
        db.close()


def _generate_due_marks_notifications() -> None:
    try:
        _ensure_initial_password_column()
        db = SessionLocal()
        try:
            notifications.generate_due_marks_notifications(db)
        finally:
            db.close()
    except Exception:
        logger.exception("Could not generate overdue marks notifications.")


def _run_scheduled_maintenance() -> None:
    _release_due_salary_slips()
    _generate_due_marks_notifications()


def _expire_due_late_student_attendance() -> None:
    try:
        attendance.expire_due_late_student_attendance()
    except Exception:
        logger.exception("Could not expire late student attendance records.")


async def _scheduled_maintenance_loop() -> None:
    while True:
        await asyncio.sleep(60 * 60)
        _run_scheduled_maintenance()


async def _late_attendance_expiry_loop() -> None:
    while True:
        await asyncio.sleep(60)
        _expire_due_late_student_attendance()


@asynccontextmanager
async def lifespan(_: FastAPI):
    _run_scheduled_maintenance()
    release_task = asyncio.create_task(_scheduled_maintenance_loop())
    late_attendance_task = asyncio.create_task(_late_attendance_expiry_loop())
    _expire_due_late_student_attendance()
    try:
        yield
    finally:
        release_task.cancel()
        late_attendance_task.cancel()
        with suppress(asyncio.CancelledError):
            await release_task
        with suppress(asyncio.CancelledError):
            await late_attendance_task


app = FastAPI(title="School Management System", lifespan=lifespan)

# CORS Configuration
origins = [
    "http://localhost:5173",  # React Vite
    "http://127.0.0.1:5173",
    "http://localhost:3000",  # Docker frontend
    "http://127.0.0.1:3000",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(courses.router)
app.include_router(dashboard.router)
app.include_router(fees.router)
app.include_router(salaries.router)
app.include_router(students.router)
app.include_router(admissions.router)
app.include_router(teachers.router)
app.include_router(academics.router)
app.include_router(attendance.router)
app.include_router(reports.router)
app.include_router(leave_requests.router)
app.include_router(non_teaching_staff.router)
app.include_router(parent_concerns.router)
app.include_router(permissions.router)
app.include_router(marks.router)
app.include_router(notifications.router)
app.include_router(circulars_schedules.router)
app.include_router(announcements.router)
app.include_router(homework.router)
app.include_router(messages.router)
app.include_router(stationery.router)

@app.get("/")
def root():
    return {"message": "API Running"}
