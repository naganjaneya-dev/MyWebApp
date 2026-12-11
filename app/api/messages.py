import logging
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.config import settings
from app.core.database import SessionLocal, get_db
from app.core.dependencies import get_current_user
from app.core.permissions import normalize_role
from app.schemas.messages import MessageSendRequest
from app.services.messaging import (
    MessageDeliveryError,
    channel_is_configured,
    mask_phone,
    normalize_phone,
    send_twilio_message,
)


logger = logging.getLogger(__name__)
router = APIRouter(prefix="/messages", tags=["Messages"])
MESSAGING_ROLES = {"admin", "front_office"}
MAX_RECIPIENTS = 500


def _messaging_user(db: Session, current_user: dict):
    user = db.execute(text("""
        SELECT id, role
        FROM users
        WHERE lower(email::text) = lower(:email)
        LIMIT 1
    """), {"email": current_user.get("sub", "")}).mappings().one_or_none()
    if not user or normalize_role(user["role"]) not in MESSAGING_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the Principal and Front Office can send family messages.",
        )
    return user


def _load_recipients(db: Session, school_id, grade: str | None = None) -> tuple[list[dict], int]:
    rows = db.execute(text("""
        SELECT concat_ws(' ', parent.first_name, parent.last_name) AS recipient_name,
               concat_ws(' ', student.first_name, student.middle_name, student.last_name) AS student_name,
               school_class.name || '-' || section.name AS grade,
               parent.phone AS phone
        FROM students student
        JOIN student_enrollments enrollment
          ON enrollment.school_id = student.school_id
         AND enrollment.student_id = student.id
         AND enrollment.status = 'ACTIVE'
        JOIN academic_years academic_year
          ON academic_year.school_id = enrollment.school_id
         AND academic_year.id = enrollment.academic_year_id
         AND academic_year.is_current = TRUE
        JOIN sections section
          ON section.school_id = enrollment.school_id
         AND section.id = enrollment.section_id
        JOIN classes school_class
          ON school_class.school_id = section.school_id
         AND school_class.id = section.class_id
        JOIN student_parents link
          ON link.school_id = student.school_id
         AND link.student_id = student.id
         AND link.receives_notifications = TRUE
        JOIN parents parent
          ON parent.school_id = link.school_id
         AND parent.id = link.parent_id
        WHERE student.school_id = :school_id
          AND student.status = 'ACTIVE'
          AND parent.phone IS NOT NULL
          AND (:grade IS NULL OR school_class.name || '-' || section.name = :grade)
        ORDER BY grade, student_name, recipient_name
    """), {"school_id": school_id, "grade": grade}).mappings().all()

    valid_by_phone: dict[str, dict] = {}
    invalid_numbers: set[str] = set()
    for row in rows:
        raw_phone = str(row["phone"] or "").strip()
        phone = normalize_phone(raw_phone)
        if not phone:
            invalid_numbers.add(re.sub(r"\D", "", raw_phone) or raw_phone)
            continue
        if phone not in valid_by_phone:
            valid_by_phone[phone] = {
                "phone": phone,
                "recipient_name": str(row["recipient_name"] or "Parent / guardian").strip(),
                "student_name": str(row["student_name"] or "Student").strip(),
                "grade": row["grade"],
            }
    return list(valid_by_phone.values()), len(invalid_numbers)


def _grade_options(db: Session, school_id) -> list[str]:
    return list(db.execute(text("""
        SELECT DISTINCT school_class.name || '-' || section.name AS grade
        FROM student_enrollments enrollment
        JOIN academic_years academic_year
          ON academic_year.school_id = enrollment.school_id
         AND academic_year.id = enrollment.academic_year_id
         AND academic_year.is_current = TRUE
        JOIN sections section
          ON section.school_id = enrollment.school_id
         AND section.id = enrollment.section_id
        JOIN classes school_class
          ON school_class.school_id = section.school_id
         AND school_class.id = section.class_id
        JOIN students student
          ON student.school_id = enrollment.school_id
         AND student.id = enrollment.student_id
         AND student.status = 'ACTIVE'
        WHERE enrollment.school_id = :school_id
          AND enrollment.status = 'ACTIVE'
        ORDER BY grade
    """), {"school_id": school_id}).scalars().all())


@router.get("/options")
def get_message_options(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _messaging_user(db, current_user)
    school_id = _school_id_for_user(db, current_user)
    return {
        "channels": {
            "SMS": {"configured": channel_is_configured("SMS")},
            "WHATSAPP": {"configured": channel_is_configured("WHATSAPP")},
        },
        "max_recipients": MAX_RECIPIENTS,
        "grades": _grade_options(db, school_id),
    }


@router.get("/preview")
def preview_message_recipients(
    grade: str | None = Query(default=None, max_length=100),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _messaging_user(db, current_user)
    school_id = _school_id_for_user(db, current_user)
    recipients, invalid_count = _load_recipients(db, school_id, grade)
    return {
        "recipient_count": len(recipients),
        "invalid_count": invalid_count,
        "sample": [
            {
                "recipient_name": recipient["recipient_name"],
                "student_name": recipient["student_name"],
                "grade": recipient["grade"],
                "masked_phone": mask_phone(recipient["phone"]),
            }
            for recipient in recipients[:8]
        ],
    }


def _process_campaign(campaign_id: UUID) -> None:
    db = SessionLocal()
    try:
        campaign = db.execute(text("""
            SELECT id, school_id, channel, body
            FROM communication_campaigns
            WHERE id = :campaign_id AND status = 'PROCESSING'
        """), {"campaign_id": campaign_id}).mappings().one_or_none()
        if not campaign:
            return

        recipients = db.execute(text("""
            SELECT id, phone
            FROM communication_message_recipients
            WHERE campaign_id = :campaign_id AND status = 'QUEUED'
            ORDER BY created_at
        """), {"campaign_id": campaign_id}).mappings().all()

        with ThreadPoolExecutor(max_workers=8) as executor:
            future_recipients = {
                executor.submit(
                    send_twilio_message,
                    campaign["channel"],
                    recipient["phone"],
                    campaign["body"],
                ): recipient
                for recipient in recipients
            }
            for future in as_completed(future_recipients):
                recipient = future_recipients[future]
                try:
                    provider_result = future.result()
                    db.execute(text("""
                        UPDATE communication_message_recipients
                        SET status = 'SENT', provider_message_id = :provider_message_id,
                            provider_status = :provider_status,
                            sent_at = now(), updated_at = now()
                        WHERE id = :recipient_id AND campaign_id = :campaign_id
                    """), {
                        "provider_message_id": provider_result.get("message_id"),
                        "provider_status": provider_result.get("status"),
                        "recipient_id": recipient["id"],
                        "campaign_id": campaign_id,
                    })
                except MessageDeliveryError as error:
                    db.execute(text("""
                        UPDATE communication_message_recipients
                        SET status = 'FAILED', error_message = :error_message,
                            updated_at = now()
                        WHERE id = :recipient_id AND campaign_id = :campaign_id
                    """), {
                        "error_message": str(error)[:500],
                        "recipient_id": recipient["id"],
                        "campaign_id": campaign_id,
                    })
                except Exception:
                    db.execute(text("""
                        UPDATE communication_message_recipients
                        SET status = 'FAILED',
                            error_message = 'The messaging provider could not process this recipient.',
                            updated_at = now()
                        WHERE id = :recipient_id AND campaign_id = :campaign_id
                    """), {"recipient_id": recipient["id"], "campaign_id": campaign_id})
                    logger.exception("Message delivery failed for campaign %s", campaign_id)
                counts = db.execute(text("""
                    SELECT COUNT(*) FILTER (WHERE status = 'SENT') AS sent_count,
                           COUNT(*) FILTER (WHERE status = 'FAILED') AS failed_count
                    FROM communication_message_recipients
                    WHERE campaign_id = :campaign_id
                """), {"campaign_id": campaign_id}).mappings().one()
                db.execute(text("""
                    UPDATE communication_campaigns
                    SET accepted_count = :accepted_count,
                        failed_count = :failed_count,
                        updated_at = now()
                    WHERE id = :campaign_id
                """), {
                    "accepted_count": counts["sent_count"] or 0,
                    "failed_count": counts["failed_count"] or 0,
                    "campaign_id": campaign_id,
                })
                db.commit()

        counts = db.execute(text("""
            SELECT COUNT(*) FILTER (WHERE status = 'SENT') AS sent_count,
                   COUNT(*) FILTER (WHERE status = 'FAILED') AS failed_count
            FROM communication_message_recipients
            WHERE campaign_id = :campaign_id
        """), {"campaign_id": campaign_id}).mappings().one()
        sent_count = int(counts["sent_count"] or 0)
        failed_count = int(counts["failed_count"] or 0)
        campaign_status = "FAILED" if sent_count == 0 else "PARTIAL" if failed_count else "SENT"
        db.execute(text("""
            UPDATE communication_campaigns
            SET status = :status, accepted_count = :accepted_count,
                failed_count = :failed_count, updated_at = now()
            WHERE id = :campaign_id
        """), {
            "status": campaign_status,
            "accepted_count": sent_count,
            "failed_count": failed_count,
            "campaign_id": campaign_id,
        })
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Could not finish messaging campaign %s", campaign_id)
    finally:
        db.close()


@router.post("", status_code=status.HTTP_202_ACCEPTED)
def send_message(
    payload: MessageSendRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    user = _messaging_user(db, current_user)
    if not channel_is_configured(payload.channel):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"{payload.channel.title()} sending is not configured. Add the Twilio settings on the server and restart the API.",
        )

    school_id = _school_id_for_user(db, current_user)
    recipients, invalid_count = _load_recipients(db, school_id, payload.grade)
    if not recipients:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="There are no valid guardian phone numbers in this audience.")
    if len(recipients) > MAX_RECIPIENTS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"This audience has {len(recipients)} valid numbers. Choose a grade with {MAX_RECIPIENTS} or fewer recipients.",
        )
    if len(recipients) != payload.confirm_recipient_count:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The audience changed since its preview. Refresh the recipient preview before sending.",
        )

    campaign_id = db.execute(text("""
        INSERT INTO communication_campaigns (
            school_id, channel, target_grade, body, status,
            recipient_count, invalid_count, created_by
        ) VALUES (
            :school_id, :channel, :target_grade, :body, 'PROCESSING',
            :recipient_count, :invalid_count, :created_by
        )
        RETURNING id
    """), {
        "school_id": school_id,
        "channel": payload.channel,
        "target_grade": payload.grade,
        "body": payload.body,
        "recipient_count": len(recipients),
        "invalid_count": invalid_count,
        "created_by": user["id"],
    }).scalar_one()
    for recipient in recipients:
        db.execute(text("""
            INSERT INTO communication_message_recipients (
                school_id, campaign_id, recipient_name, student_name,
                grade, phone, status
            ) VALUES (
                :school_id, :campaign_id, :recipient_name, :student_name,
                :grade, :phone, 'QUEUED'
            )
        """), {
            "school_id": school_id,
            "campaign_id": campaign_id,
            **recipient,
        })
    db.commit()
    background_tasks.add_task(_process_campaign, campaign_id)
    return {
        "campaign_id": str(campaign_id),
        "status": "PROCESSING",
        "recipient_count": len(recipients),
        "invalid_count": invalid_count,
        "message": f"Messaging started for {len(recipients)} guardian phone number(s).",
    }


@router.get("")
def list_message_campaigns(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _messaging_user(db, current_user)
    school_id = _school_id_for_user(db, current_user)
    rows = db.execute(text("""
        SELECT id, channel, target_grade, body, status, recipient_count,
               accepted_count, failed_count, invalid_count, created_at
        FROM communication_campaigns
        WHERE school_id = :school_id
        ORDER BY created_at DESC
        LIMIT 20
    """), {"school_id": school_id}).mappings().all()
    return [
        {
            "id": str(row["id"]),
            "channel": row["channel"],
            "grade": row["target_grade"],
            "body_preview": row["body"][:160],
            "status": row["status"],
            "recipient_count": row["recipient_count"],
            "accepted_count": row["accepted_count"],
            "failed_count": row["failed_count"],
            "invalid_count": row["invalid_count"],
            "created_at": row["created_at"].isoformat(),
        }
        for row in rows
    ]


@router.get("/{campaign_id}")
def get_message_campaign(
    campaign_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _messaging_user(db, current_user)
    school_id = _school_id_for_user(db, current_user)
    campaign = db.execute(text("""
        SELECT id, channel, target_grade, body, status, recipient_count,
               accepted_count, failed_count, invalid_count, created_at
        FROM communication_campaigns
        WHERE id = :campaign_id AND school_id = :school_id
    """), {"campaign_id": campaign_id, "school_id": school_id}).mappings().one_or_none()
    if not campaign:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message campaign not found.")

    recipients = db.execute(text("""
        SELECT recipient_name, student_name, grade, phone, status, error_message
        FROM communication_message_recipients
        WHERE campaign_id = :campaign_id AND school_id = :school_id
        ORDER BY student_name, recipient_name
    """), {"campaign_id": campaign_id, "school_id": school_id}).mappings().all()
    return {
        "id": str(campaign["id"]),
        "channel": campaign["channel"],
        "grade": campaign["target_grade"],
        "body": campaign["body"],
        "status": campaign["status"],
        "recipient_count": campaign["recipient_count"],
        "accepted_count": campaign["accepted_count"],
        "failed_count": campaign["failed_count"],
        "invalid_count": campaign["invalid_count"],
        "created_at": campaign["created_at"].isoformat(),
        "recipients": [
            {
                "recipient_name": recipient["recipient_name"],
                "student_name": recipient["student_name"],
                "grade": recipient["grade"],
                "masked_phone": mask_phone(recipient["phone"]),
                "status": recipient["status"],
                "error_message": recipient["error_message"],
            }
            for recipient in recipients
        ],
    }
