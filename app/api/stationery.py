from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.stationery import StationeryPurchase, StationeryRequestCreate, StationeryReview


router = APIRouter(prefix="/stationery", tags=["Stationery"])

FRONT_OFFICE_ROLES = {"front_office"}
BACK_OFFICE_ROLES = {"back_office", "accountant"}
REQUESTER_ROLES = {"teacher", "admin", "administrator", "principal"}


def _role(user: dict) -> str:
    return str(user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")


def _user_id(db: Session, user: dict) -> UUID:
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": user.get("sub", "")}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The signed-in account could not be resolved.")
    return user_id


def _request_select():
    return """
        SELECT request.id, request.item_name, request.quantity, request.purpose,
               request.needed_by, request.status, request.requested_by,
               request.requested_for, request.front_office_note,
               request.front_office_reviewed_at, request.forwarded_at,
               request.back_office_note, request.back_office_reviewed_at,
               request.vendor_name, request.purchase_amount, request.purchase_date,
               request.purchase_note, request.bill_is_physical, request.purchased_at,
               request.bill_submitted_at, request.bill_received_at,
               request.created_at, request.updated_at,
               COALESCE(NULLIF(concat_ws(' ', requester.first_name, requester.last_name), ''), requester.email::text) AS requester_name,
               requester.role AS requester_role,
               COALESCE(NULLIF(concat_ws(' ', recipient.first_name, recipient.last_name), ''), recipient.email::text) AS requested_for_name,
               recipient.role AS requested_for_role
        FROM stationery_requests request
        JOIN users requester ON requester.id = request.requested_by
        JOIN users recipient ON recipient.id = request.requested_for
    """


def _notify_users(
    db: Session,
    school_id,
    user_ids: list[UUID | None],
    request_id: UUID,
    notification_type: str,
    title: str,
    message: str,
):
    for user_id in {user_id for user_id in user_ids if user_id is not None}:
        db.execute(text("""
            INSERT INTO user_notifications (
                school_id, user_id, notification_type, source_id, title, message, href
            ) VALUES (
                :school_id, :user_id, :notification_type, :request_id,
                :title, :message, '/stationery'
            )
            ON CONFLICT (school_id, user_id, notification_type, source_id) DO UPDATE
            SET title = EXCLUDED.title, message = EXCLUDED.message, href = EXCLUDED.href,
                is_read = FALSE, dismissed_at = NULL, resolved_at = NULL, updated_at = now()
        """), {
            "school_id": school_id,
            "user_id": user_id,
            "notification_type": notification_type,
            "request_id": request_id,
            "title": title,
            "message": message,
        })


def _notify_role(
    db: Session,
    school_id,
    roles: set[str],
    request_id: UUID,
    notification_type: str,
    title: str,
    message: str,
    exclude_user_id: UUID | None = None,
):
    role_params = {f"role_{index}": role for index, role in enumerate(sorted(roles))}
    role_placeholders = ", ".join(f":{name}" for name in role_params)
    db.execute(text(f"""
        INSERT INTO user_notifications (
            school_id, user_id, notification_type, source_id, title, message, href
        )
        SELECT DISTINCT :school_id, recipient.id, :notification_type, :request_id,
               :title, :message, '/stationery'
        FROM users recipient
        JOIN school_users membership ON membership.user_id = recipient.id
        WHERE membership.school_id = :school_id
          AND membership.is_active = TRUE
          AND recipient.is_active = TRUE
          AND lower(replace(replace(recipient.role, ' ', '_'), '-', '_')) IN ({role_placeholders})
          AND (:exclude_user_id IS NULL OR recipient.id <> :exclude_user_id)
        ON CONFLICT (school_id, user_id, notification_type, source_id) DO UPDATE
        SET title = EXCLUDED.title, message = EXCLUDED.message, href = EXCLUDED.href,
            is_read = FALSE, dismissed_at = NULL, resolved_at = NULL, updated_at = now()
    """), {
        "school_id": school_id,
        "notification_type": notification_type,
        "request_id": request_id,
        "title": title,
        "message": message,
        "exclude_user_id": exclude_user_id,
        **role_params,
    })


def _get_request(db: Session, school_id, request_id: UUID, *, lock: bool = False):
    statement = f"""
        {_request_select()}
        WHERE request.id = :request_id AND request.school_id = :school_id
        {"FOR UPDATE OF request" if lock else ""}
    """
    return db.execute(text(statement), {"request_id": request_id, "school_id": school_id}).mappings().one_or_none()


def _raise_request_state(status_value: str, expected: str):
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=f"This stationery request is {status_value.replace('_', ' ').lower()}. Expected {expected.replace('_', ' ').lower()}.",
    )


@router.get("")
def list_stationery_requests(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in FRONT_OFFICE_ROLES | BACK_OFFICE_ROLES | REQUESTER_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Stationery requests are not available for this account role.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    params = {"school_id": school_id}
    filters = ["request.school_id = :school_id"]
    if role in REQUESTER_ROLES:
        params["user_id"] = user_id
        filters.append("(request.requested_by = :user_id OR request.requested_for = :user_id)")
    elif role in BACK_OFFICE_ROLES:
        filters.append("request.status NOT IN ('PENDING_FRONT_OFFICE', 'REJECTED_FRONT_OFFICE')")

    rows = db.execute(text(f"""
        {_request_select()}
        WHERE {' AND '.join(filters)}
        ORDER BY CASE request.status
                   WHEN 'PENDING_FRONT_OFFICE' THEN 0
                   WHEN 'PENDING_BACK_OFFICE' THEN 1
                   WHEN 'APPROVED' THEN 2
                   ELSE 3
                 END,
                 request.created_at DESC
        LIMIT 500
    """), params).mappings().all()

    people = []
    if role in FRONT_OFFICE_ROLES:
        people = db.execute(text("""
            SELECT DISTINCT
                   person.id, concat_ws(' ', person.first_name, person.last_name) AS name,
                   person.email::text AS email, person.role
            FROM users person
            JOIN school_users membership ON membership.user_id = person.id
            WHERE membership.school_id = :school_id
              AND membership.is_active = TRUE
              AND person.is_active = TRUE
              AND lower(replace(replace(person.role, ' ', '_'), '-', '_'))
                  IN ('teacher', 'admin', 'administrator', 'principal')
            ORDER BY name, email
        """), {"school_id": school_id}).mappings().all()

    return {"requests": [dict(row) for row in rows], "people": [dict(row) for row in people]}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_stationery_request(
    payload: StationeryRequestCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in FRONT_OFFICE_ROLES | REQUESTER_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Front Office, Principal, or Teachers can submit stationery requests.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    if role in FRONT_OFFICE_ROLES:
        if payload.requested_for_user_id is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Select the person who needs the stationery item.")
        recipient = db.execute(text("""
            SELECT person.id, person.role
            FROM users person
            WHERE person.id = :person_id
              AND person.is_active = TRUE
              AND EXISTS (
                  SELECT 1 FROM school_users membership
                  WHERE membership.user_id = person.id
                    AND membership.school_id = :school_id
                    AND membership.is_active = TRUE
              )
              AND lower(replace(replace(person.role, ' ', '_'), '-', '_'))
                  IN ('teacher', 'admin', 'administrator', 'principal')
            LIMIT 1
        """), {"person_id": payload.requested_for_user_id, "school_id": school_id}).mappings().one_or_none()
        if recipient is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Select an active Teacher or Principal account in your school.")
        requested_for = recipient["id"]
        request_status = "PENDING_BACK_OFFICE"
    else:
        if payload.requested_for_user_id is not None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="You can only request stationery for your own account.")
        requested_for = user_id
        request_status = "PENDING_FRONT_OFFICE"

    request_id = db.execute(text("""
        INSERT INTO stationery_requests (
            school_id, item_name, quantity, purpose, needed_by,
            status, requested_by, requested_for
        ) VALUES (
            :school_id, :item_name, :quantity, :purpose, :needed_by,
            :request_status, :requested_by, :requested_for
        ) RETURNING id
    """), {
        "school_id": school_id,
        "item_name": payload.item_name,
        "quantity": payload.quantity,
        "purpose": payload.purpose,
        "needed_by": payload.needed_by,
        "request_status": request_status,
        "requested_by": user_id,
        "requested_for": requested_for,
    }).scalar_one()

    if role in FRONT_OFFICE_ROLES:
        _notify_role(
            db, school_id, BACK_OFFICE_ROLES, request_id,
            "STATIONERY_BACK_OFFICE_REVIEW", "Stationery approval requested",
            f"Front Office sent {payload.item_name} (quantity {payload.quantity}) for Back Office approval.",
            exclude_user_id=user_id,
        )
        message = "The desk stationery request was sent to Back Office for approval."
    else:
        _notify_role(
            db, school_id, FRONT_OFFICE_ROLES, request_id,
            "STATIONERY_FRONT_OFFICE_REVIEW", "New stationery request",
            f"{payload.item_name} (quantity {payload.quantity}) is waiting for Front Office review.",
            exclude_user_id=user_id,
        )
        message = "The stationery request was sent to Front Office for review."
    db.commit()
    return {"id": str(request_id), "message": message}


@router.post("/{request_id}/front-office-review")
def review_stationery_request_front_office(
    request_id: UUID,
    payload: StationeryReview,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) not in FRONT_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Front Office can review new stationery requests.")
    if payload.action not in {"FORWARD", "REJECT"}:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Choose forward or reject for Front Office review.")

    school_id = _school_id_for_user(db, current_user)
    reviewer_id = _user_id(db, current_user)
    request = _get_request(db, school_id, request_id, lock=True)
    if request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The stationery request could not be found.")
    if request["status"] != "PENDING_FRONT_OFFICE":
        _raise_request_state(request["status"], "pending Front Office review")

    new_status = "PENDING_BACK_OFFICE" if payload.action == "FORWARD" else "REJECTED_FRONT_OFFICE"
    db.execute(text("""
        UPDATE stationery_requests
        SET status = :new_status, front_office_note = :note,
            front_office_reviewed_by = :reviewer_id, front_office_reviewed_at = now(),
            forwarded_by = CASE WHEN :is_forward THEN :reviewer_id ELSE forwarded_by END,
            forwarded_at = CASE WHEN :is_forward THEN now() ELSE forwarded_at END,
            updated_at = now()
        WHERE id = :request_id AND school_id = :school_id
    """), {
        "new_status": new_status,
        "note": payload.note,
        "reviewer_id": reviewer_id,
        "is_forward": payload.action == "FORWARD",
        "request_id": request_id,
        "school_id": school_id,
    })
    if payload.action == "FORWARD":
        _notify_role(
            db, school_id, BACK_OFFICE_ROLES, request_id,
            "STATIONERY_BACK_OFFICE_REVIEW", "Stationery approval requested",
            f"Front Office sent {request['item_name']} (quantity {request['quantity']}) for Back Office approval."
            + (f" Note: {payload.note}" if payload.note else ""),
            exclude_user_id=reviewer_id,
        )
        _notify_users(
            db, school_id, [request["requested_for"]], request_id,
            "STATIONERY_FORWARDED", "Stationery request forwarded",
            f"Your request for {request['item_name']} was sent to Back Office for approval.",
        )
        message = "The stationery request was sent to Back Office for approval."
    else:
        _notify_users(
            db, school_id, [request["requested_by"], request["requested_for"]], request_id,
            "STATIONERY_REJECTED_FRONT_OFFICE", "Stationery request declined",
            f"Front Office declined the request for {request['item_name']}" + (f": {payload.note}" if payload.note else "."),
        )
        message = "The stationery request was declined."
    db.commit()
    return {"id": str(request_id), "status": new_status, "message": message}


@router.post("/{request_id}/back-office-review")
def review_stationery_request_back_office(
    request_id: UUID,
    payload: StationeryReview,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) not in BACK_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Back Office can approve stationery requests.")
    if payload.action not in {"APPROVE", "REJECT"}:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Choose approve or reject for Back Office review.")

    school_id = _school_id_for_user(db, current_user)
    reviewer_id = _user_id(db, current_user)
    request = _get_request(db, school_id, request_id, lock=True)
    if request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The stationery request could not be found.")
    if request["status"] != "PENDING_BACK_OFFICE":
        _raise_request_state(request["status"], "pending Back Office approval")

    approved = payload.action == "APPROVE"
    new_status = "APPROVED" if approved else "REJECTED_BACK_OFFICE"
    db.execute(text("""
        UPDATE stationery_requests
        SET status = :new_status, back_office_note = :note,
            back_office_reviewed_by = :reviewer_id, back_office_reviewed_at = now(),
            updated_at = now()
        WHERE id = :request_id AND school_id = :school_id
    """), {
        "new_status": new_status,
        "note": payload.note,
        "reviewer_id": reviewer_id,
        "request_id": request_id,
        "school_id": school_id,
    })
    if approved:
        _notify_role(
            db, school_id, FRONT_OFFICE_ROLES, request_id,
            "STATIONERY_BACK_OFFICE_DECISION", "Stationery request approved",
            f"Back Office approved {request['item_name']} (quantity {request['quantity']}).",
            exclude_user_id=reviewer_id,
        )
        message = "The stationery request was approved. Front Office can record the purchase."
    else:
        _notify_users(
            db, school_id, [request["requested_by"], request["requested_for"]], request_id,
            "STATIONERY_REJECTED_BACK_OFFICE", "Stationery request not approved",
            f"Back Office declined the request for {request['item_name']}" + (f": {payload.note}" if payload.note else "."),
        )
        _notify_role(
            db, school_id, FRONT_OFFICE_ROLES, request_id,
            "STATIONERY_BACK_OFFICE_DECISION", "Stationery request not approved",
            f"Back Office declined {request['item_name']} (quantity {request['quantity']})."
            + (f" Note: {payload.note}" if payload.note else ""),
            exclude_user_id=reviewer_id,
        )
        message = "The stationery request was declined."
    db.commit()
    return {"id": str(request_id), "status": new_status, "message": message}


@router.post("/{request_id}/purchase")
def record_stationery_purchase(
    request_id: UUID,
    payload: StationeryPurchase,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) not in FRONT_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Front Office can record stationery purchases.")

    school_id = _school_id_for_user(db, current_user)
    purchaser_id = _user_id(db, current_user)
    request = _get_request(db, school_id, request_id, lock=True)
    if request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The stationery request could not be found.")
    if request["status"] != "APPROVED":
        _raise_request_state(request["status"], "approved")

    purchase_status = "PURCHASED" if payload.bill_is_physical else "COMPLETED"
    db.execute(text("""
        UPDATE stationery_requests
        SET status = :purchase_status, vendor_name = :vendor_name,
            purchase_amount = :purchase_amount, purchase_date = :purchase_date,
            purchase_note = :note, bill_is_physical = :bill_is_physical,
            purchased_by = :purchaser_id, purchased_at = now(), updated_at = now()
        WHERE id = :request_id AND school_id = :school_id
    """), {
        "purchase_status": purchase_status,
        "vendor_name": payload.vendor_name,
        "purchase_amount": payload.purchase_amount,
        "purchase_date": payload.purchase_date,
        "note": payload.note,
        "bill_is_physical": payload.bill_is_physical,
        "purchaser_id": purchaser_id,
        "request_id": request_id,
        "school_id": school_id,
    })
    _notify_users(
        db, school_id, [request["requested_for"], request["requested_by"]], request_id,
        "STATIONERY_PURCHASED", "Stationery purchased",
        f"{request['item_name']} (quantity {request['quantity']}) was purchased on {payload.purchase_date.isoformat()} for {payload.purchase_amount}."
        + (" Front Office will submit the physical bill to Back Office." if payload.bill_is_physical else ""),
    )
    _notify_role(
        db, school_id, BACK_OFFICE_ROLES, request_id,
        "STATIONERY_PURCHASE_RECORD", "Stationery purchase recorded",
        f"Front Office purchased {request['item_name']} (quantity {request['quantity']}) for {payload.purchase_amount}.",
        exclude_user_id=purchaser_id,
    )
    db.commit()
    return {"id": str(request_id), "status": purchase_status, "message": "The purchase was recorded and the concerned person was notified."}


@router.post("/{request_id}/submit-bill")
def submit_stationery_physical_bill(
    request_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) not in FRONT_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Front Office can submit the physical bill.")

    school_id = _school_id_for_user(db, current_user)
    submitter_id = _user_id(db, current_user)
    request = _get_request(db, school_id, request_id, lock=True)
    if request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The stationery request could not be found.")
    if request["status"] != "PURCHASED" or not request["bill_is_physical"]:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only a purchased item with a physical bill can be submitted to Back Office.")

    db.execute(text("""
        UPDATE stationery_requests
        SET status = 'BILL_SUBMITTED', bill_submitted_at = now(), updated_at = now()
        WHERE id = :request_id AND school_id = :school_id
    """), {"request_id": request_id, "school_id": school_id})
    _notify_role(
        db, school_id, BACK_OFFICE_ROLES, request_id,
        "STATIONERY_PHYSICAL_BILL", "Physical stationery bill submitted",
        f"Front Office submitted the physical bill for {request['item_name']} to Back Office.",
        exclude_user_id=submitter_id,
    )
    db.commit()
    return {"id": str(request_id), "status": "BILL_SUBMITTED", "message": "The physical bill was marked as submitted to Back Office."}


@router.post("/{request_id}/confirm-bill")
def confirm_stationery_physical_bill(
    request_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) not in BACK_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Back Office can confirm receipt of the physical bill.")

    school_id = _school_id_for_user(db, current_user)
    receiver_id = _user_id(db, current_user)
    request = _get_request(db, school_id, request_id, lock=True)
    if request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The stationery request could not be found.")
    if request["status"] != "BILL_SUBMITTED":
        _raise_request_state(request["status"], "physical bill submitted")

    db.execute(text("""
        UPDATE stationery_requests
        SET status = 'COMPLETED', bill_received_at = now(), updated_at = now()
        WHERE id = :request_id AND school_id = :school_id
    """), {"request_id": request_id, "school_id": school_id})
    _notify_role(
        db, school_id, FRONT_OFFICE_ROLES, request_id,
        "STATIONERY_BILL_RECEIVED", "Physical stationery bill received",
        f"Back Office confirmed the physical bill for {request['item_name']}.",
        exclude_user_id=receiver_id,
    )
    _notify_users(
        db, school_id, [request["requested_for"]], request_id,
        "STATIONERY_BILL_RECEIVED", "Stationery request completed",
        f"Back Office received the physical bill for {request['item_name']}; the request is complete.",
    )
    db.commit()
    return {"id": str(request_id), "status": "COMPLETED", "message": "Physical bill receipt confirmed."}
