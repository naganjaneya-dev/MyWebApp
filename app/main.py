import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import auth
from app.api import users
from app.api import dashboard
from app.api import fees
from app.api import salaries
from app.api import students
from app.api import teachers
from app.api import academics
from app.api import attendance
from app.api import reports
from app.api import leave_requests
from app.api import permissions
from app.api import marks
from app.core.config import settings
from app.core.database import SessionLocal, set_tenant_context


def _release_due_salary_slips() -> None:
    if settings.DEFAULT_SCHOOL_ID is None:
        return
    db = SessionLocal()
    try:
        set_tenant_context(db, settings.DEFAULT_SCHOOL_ID)
        salaries.release_due_salary_slips(db)
    except Exception:
        db.rollback()
    finally:
        db.close()


async def _salary_slip_release_loop() -> None:
    while True:
        await asyncio.sleep(60 * 60)
        _release_due_salary_slips()


@asynccontextmanager
async def lifespan(_: FastAPI):
    _release_due_salary_slips()
    release_task = asyncio.create_task(_salary_slip_release_loop())
    try:
        yield
    finally:
        release_task.cancel()
        with suppress(asyncio.CancelledError):
            await release_task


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
app.include_router(dashboard.router)
app.include_router(fees.router)
app.include_router(salaries.router)
app.include_router(students.router)
app.include_router(teachers.router)
app.include_router(academics.router)
app.include_router(attendance.router)
app.include_router(reports.router)
app.include_router(leave_requests.router)
app.include_router(permissions.router)
app.include_router(marks.router)

@app.get("/")
def root():
    return {"message": "API Running"}
