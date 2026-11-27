from app.models.course import Course

class CourseRepository:

    @staticmethod
    def get_all(db):
        return db.query(Course).all()

    @staticmethod
    def get_by_id(db, course_id: int):
        return db.query(Course).filter(Course.id == course_id).first()

    @staticmethod
    def create(db, payload):
        course = Course(**payload.model_dump())
        db.add(course)
        db.commit()
        db.refresh(course)
        return course

    @staticmethod
    def update(db, course, data: dict):
        for field, value in data.items():
            if value is not None:
                setattr(course, field, value)
        db.commit()
        db.refresh(course)
        return course

    @staticmethod
    def delete(db, course):
        db.delete(course)
        db.commit()
