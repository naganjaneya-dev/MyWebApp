from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, role_required
from app.schemas.course import CourseCreate, CourseUpdate, CourseResponse
from app.repositories.course_repository import CourseRepository

router = APIRouter(
    prefix="/courses",
    tags=["Courses"]
)

@router.get("/", response_model=list[CourseResponse])
def get_courses(db: Session = Depends(get_db), current_user: dict = Depends(get_current_user)):
    return CourseRepository.get_all(db)

@router.get("/{course_id}", response_model=CourseResponse)
def get_course(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    course = CourseRepository.get_by_id(db, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")
    return course

@router.post("/", response_model=CourseResponse, status_code=201)
def create_course(
    payload: CourseCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(role_required(["Admin", "Teacher"]))
):
    return CourseRepository.create(db, payload)

@router.put("/{course_id}", response_model=CourseResponse)
def update_course(
    course_id: int,
    payload: CourseUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(role_required(["Admin", "Teacher"]))
):
    course = CourseRepository.get_by_id(db, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")
    return CourseRepository.update(db, course, payload.model_dump(exclude_unset=True))

@router.delete("/{course_id}", status_code=204)
def delete_course(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(role_required(["Admin"]))
):
    course = CourseRepository.get_by_id(db, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")
    CourseRepository.delete(db, course)
