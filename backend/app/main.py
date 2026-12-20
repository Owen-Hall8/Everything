import os
import jwt

from datetime import datetime, timedelta, timezone
from fastapi import Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, EmailStr
from pwdlib import PasswordHash
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.database import engine

# JWT authentication configuration
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 3000

if not JWT_SECRET_KEY:
    raise RuntimeError("JWT_SECRET_KEY is missing from the .env file")

security = HTTPBearer()

# Password hashing configuration
password_hash = PasswordHash.recommended()

app = FastAPI(
    title="Everything Reviews API",
    description="Backend for our universal rating platform",
    version="0.2.0"
)

# Allow our React frontend to communicate with the backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Data expected when someone submits a rating

class RatingCreate(BaseModel):
    item: str = Field(min_length=1)
    category: str = Field(min_length=1)
    score: float = Field(ge=0, le=10)
    review: str | None = None

class RatingUpdate(BaseModel):
    score: float = Field(ge=0, le=10)
    review: str | None = None

class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

class UserLogin(BaseModel):
    identifier: str = Field(min_length=1)
    password: str = Field(min_length=1)


@app.get("/")
def home():
    return {"message": "Welcome to the Everything Reviews API!"}


@app.get("/health")
def health_check():
    return {"status": "healthy"}


# Retrieve ratings from the database
@app.get("/ratings")
def get_ratings(limit: int = Query(default=50, ge=1, le=200)):
    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT
                    ratings.id,
                    users.username,
                    items.title AS item_title,
                    categories.name AS category,
                    ratings.score,
                    ratings.review,
                    ratings.created_at
                FROM ratings
                JOIN users ON ratings.user_id = users.id
                JOIN items ON ratings.item_id = items.id
                JOIN categories ON items.category_id = categories.id
                ORDER BY ratings.created_at DESC
                LIMIT :limit
            """),
            {"limit": limit}
        )

        return [dict(row) for row in result.mappings().all()]


# Add a new rating to the database
# Identify the currently authenticated user
def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security)
):
    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            JWT_SECRET_KEY,
            algorithms=[JWT_ALGORITHM]
        )

        user_id = payload.get("sub")

        if user_id is None:
            raise HTTPException(
                status_code=401,
                detail="Invalid authentication token."
            )

    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired authentication token."
        )

    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT id, username, email, created_at
                FROM users
                WHERE id = :user_id
            """),
            {"user_id": int(user_id)}
        )

        current_user = result.mappings().first()

    if current_user is None:
        raise HTTPException(
            status_code=401,
            detail="User account not found."
        )

    return dict(current_user)

# Add a new rating to the database
@app.post("/ratings")
def create_rating(
    rating: RatingCreate,
    current_user: dict = Depends(get_current_user)
):
    try:
        with engine.begin() as connection:

            # Find or create the category
            category_result = connection.execute(
                text("""
                    INSERT INTO categories (name)
                    VALUES (:name)
                    ON CONFLICT (name)
                    DO UPDATE SET name = EXCLUDED.name
                    RETURNING id
                """),
                {"name": rating.category}
            )

            category_id = category_result.scalar_one()

            # Find or create the item
            item_result = connection.execute(
                text("""
                    SELECT id FROM items
                    WHERE title = :title AND category_id = :category_id
                    LIMIT 1
                """),
                {
                    "title": rating.item.strip(),
                    "category_id": category_id
                }
            )

            item_id = item_result.scalar_one_or_none()

            if item_id is None:
                item_result = connection.execute(
                    text("""
                        INSERT INTO items (title, category_id)
                        VALUES (:title, :category_id)
                        RETURNING id
                    """),
                    {
                        "title": rating.item.strip(),
                        "category_id": category_id
                    }
                )
                item_id = item_result.scalar_one()

            # Save the rating under the authenticated user
            result = connection.execute(
                text("""
                    INSERT INTO ratings (user_id, item_id, score, review)
                    VALUES (:user_id, :item_id, :score, :review)
                    RETURNING id, user_id, item_id, score, review, created_at
                """),
                {
                    "user_id": current_user["id"],
                    "item_id": item_id,
                    "score": rating.score,
                    "review": rating.review
                }
            )

            return dict(result.mappings().one())

    except IntegrityError:
        raise HTTPException(
            status_code=400,
            detail="You have already rated this item, or the submitted data is invalid."
        )


# Edit an existing rating (only its owner can edit it)
@app.put("/ratings/{rating_id}")
def update_rating(
    rating_id: int,
    rating: RatingUpdate,
    current_user: dict = Depends(get_current_user)
):
    with engine.begin() as connection:
        result = connection.execute(
            text("""
                UPDATE ratings
                SET score = :score,
                    review = :review
                WHERE id = :rating_id
                  AND user_id = :user_id
                RETURNING id, user_id, item_id, score, review, created_at
            """),
            {
                "rating_id": rating_id,
                "user_id": current_user["id"],
                "score": rating.score,
                "review": rating.review
            }
        )

        updated_rating = result.mappings().first()

        if updated_rating is None:
            raise HTTPException(
                status_code=404,
                detail="Rating not found."
            )

        return dict(updated_rating)


# Delete an existing rating (only its owner can delete it)
@app.delete("/ratings/{rating_id}")
def delete_rating(
    rating_id: int,
    current_user: dict = Depends(get_current_user)
):
    with engine.begin() as connection:
        result = connection.execute(
            text("""
                DELETE FROM ratings
                WHERE id = :rating_id
                  AND user_id = :user_id
                RETURNING id
            """),
            {
                "rating_id": rating_id,
                "user_id": current_user["id"]
            }
        )

        deleted_rating = result.mappings().first()

        if deleted_rating is None:
            raise HTTPException(
                status_code=404,
                detail="Rating not found."
            )

        return {
            "message": "Rating deleted successfully.",
            "rating_id": deleted_rating["id"]
        }


# Register a new user
@app.post("/register", status_code=201)
def register_user(user: UserCreate):

    # Normalize username and email
    username = user.username.strip()
    email = str(user.email).strip().lower()

    if not username:
        raise HTTPException(
            status_code=400,
            detail="Username cannot be empty."
        )

    try:
        with engine.begin() as connection:

            # Check whether the username or email already exists
            existing_user = connection.execute(
                text("""
                    SELECT username, email
                    FROM users
                    WHERE LOWER(username) = LOWER(:username)
                       OR LOWER(email) = LOWER(:email)
                """),
                {
                    "username": username,
                    "email": email
                }
            ).mappings().first()

            if existing_user:
                if existing_user["username"].lower() == username.lower():
                    raise HTTPException(
                        status_code=409,
                        detail="That username is already taken."
                    )

                raise HTTPException(
                    status_code=409,
                    detail="An account with that email already exists."
                )

            # Hash the password
            hashed_password = password_hash.hash(user.password)

            # Create the user
            result = connection.execute(
                text("""
                    INSERT INTO users (username, email, password_hash)
                    VALUES (:username, :email, :password_hash)
                    RETURNING id, username, email, created_at
                """),
                {
                    "username": username,
                    "email": email,
                    "password_hash": hashed_password
                }
            )

            new_user = dict(result.mappings().one())

            return {
                "message": "Account created successfully!",
                "user": new_user
            }

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="That username or email is already registered."
        )
    
# Log in an existing user
@app.post("/login")
def login_user(user: UserLogin):

    identifier = user.identifier.strip()

    # Find the user by username or email
    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT id, username, email, password_hash
                FROM users
                WHERE LOWER(username) = LOWER(:identifier)
                   OR LOWER(email) = LOWER(:identifier)
            """),
            {"identifier": identifier}
        )

        existing_user = result.mappings().first()

    # Verify the account and password
    if (
        existing_user is None
        or existing_user["password_hash"] is None
        or not password_hash.verify(
            user.password,
            existing_user["password_hash"]
        )
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid username/email or password."
        )

    # Create an access token
    expiration = datetime.now(timezone.utc) + timedelta(
        minutes=ACCESS_TOKEN_EXPIRE_MINUTES
    )

    access_token = jwt.encode(
        {
            "sub": str(existing_user["id"]),
            "exp": expiration
        },
        JWT_SECRET_KEY,
        algorithm=JWT_ALGORITHM
    )

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "user": {
            "id": existing_user["id"],
            "username": existing_user["username"],
            "email": existing_user["email"]
        }
    }


# Retrieve the currently logged-in user's information
@app.get("/me")
def get_me(current_user: dict = Depends(get_current_user)):
    return current_user



# Retrieve a public user profile and their rating history
@app.get("/users/{username}")
def get_user_profile(username: str):

    with engine.connect() as connection:

        # Find the user
        user_result = connection.execute(
            text("""
                SELECT id, username, created_at
                FROM users
                WHERE LOWER(username) = LOWER(:username)
            """),
            {"username": username.strip()}
        )

        user = user_result.mappings().first()

        if user is None:
            raise HTTPException(
                status_code=404,
                detail="User not found."
            )

        # Retrieve all ratings made by this user
        ratings_result = connection.execute(
            text("""
                SELECT
                    ratings.id,
                    items.title AS item_title,
                    categories.name AS category,
                    ratings.score,
                    ratings.review,
                    ratings.created_at
                FROM ratings
                JOIN items ON ratings.item_id = items.id
                JOIN categories ON items.category_id = categories.id
                WHERE ratings.user_id = :user_id
                ORDER BY ratings.created_at DESC
            """),
            {"user_id": user["id"]}
        )

        ratings = [
            dict(row)
            for row in ratings_result.mappings().all()
        ]

    # Calculate profile statistics
    category_counts = {}

    for rating in ratings:
        category = rating["category"]
        category_counts[category] = category_counts.get(category, 0) + 1

        # Convert database Decimal values to regular floats
        rating["score"] = float(rating["score"])

    total_ratings = len(ratings)

    average_score = (
        round(sum(rating["score"] for rating in ratings) / total_ratings, 1)
        if total_ratings > 0
        else None
    )

    return {
        "user": {
            "id": user["id"],
            "username": user["username"],
            "created_at": user["created_at"]
        },
        "stats": {
            "total_ratings": total_ratings,
            "average_score": average_score,
            "category_counts": category_counts
        },
        "ratings": ratings
    }

@app.get("/items/search")
def search_items(q: str, category: str = "", limit: int = 20):
    """
    Search the shared item catalog.
    Example: /items/search?q=interstellar
    """

    search_term = q.strip()

    if len(search_term) < 2:
        raise HTTPException(
            status_code=400,
            detail="Search must contain at least 2 characters."
        )

    limit = max(1, min(limit, 50))

    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT
                    i.id,
                    i.title,
                    c.name AS category,
                    ROUND(AVG(r.score), 1) AS average_score,
                    COUNT(r.id) AS rating_count
                FROM items i
                JOIN categories c
                    ON c.id = i.category_id
                LEFT JOIN ratings r
                    ON r.item_id = i.id
                WHERE
                    i.title ILIKE :search_pattern
                    AND (
                        :category = ''
                        OR LOWER(c.name) = LOWER(:category)
                    )
                GROUP BY i.id, i.title, c.name
                ORDER BY
                    COUNT(r.id) DESC,
                    i.title ASC
                LIMIT :limit
            """),
            {
                "search_pattern": f"%{search_term}%",
                "category": category.strip(),
                "limit": limit
            }
        )

        items = result.mappings().all()

    return [
        {
            "id": item["id"],
            "title": item["title"],
            "category": item["category"],
            "average_score": (
                float(item["average_score"])
                if item["average_score"] is not None
                else None
            ),
            "rating_count": item["rating_count"]
        }
        for item in items
    ]

@app.get("/items/{item_id}")
def get_item(item_id: int):
    """
    Retrieve an item's details and all its ratings.
    Example: /items/1
    """

    with engine.connect() as connection:
        item_result = connection.execute(
            text("""
                SELECT
                    i.id,
                    i.title,
                    i.description,
                    c.name AS category,
                    ROUND(AVG(r.score), 1) AS average_score,
                    COUNT(r.id) AS rating_count
                FROM items i
                JOIN categories c
                    ON c.id = i.category_id
                LEFT JOIN ratings r
                    ON r.item_id = i.id
                WHERE i.id = :item_id
                GROUP BY
                    i.id,
                    i.title,
                    i.description,
                    c.name
            """),
            {"item_id": item_id}
        )

        item = item_result.mappings().first()

        if item is None:
            raise HTTPException(
                status_code=404,
                detail="Item not found."
            )

        ratings_result = connection.execute(
            text("""
                SELECT
                    r.id,
                    r.score,
                    r.review,
                    r.created_at,
                    u.username
                FROM ratings r
                JOIN users u
                    ON u.id = r.user_id
                WHERE r.item_id = :item_id
                ORDER BY r.created_at DESC
            """),
            {"item_id": item_id}
        )

        ratings = ratings_result.mappings().all()

    return {
        "item": {
            "id": item["id"],
            "title": item["title"],
            "description": item["description"],
            "category": item["category"],
            "average_score": (
                float(item["average_score"])
                if item["average_score"] is not None
                else None
            ),
            "rating_count": item["rating_count"]
        },
        "ratings": [
            {
                "id": rating["id"],
                "username": rating["username"],
                "score": float(rating["score"]),
                "review": rating["review"],
                "created_at": rating["created_at"]
            }
            for rating in ratings
        ]
    }
