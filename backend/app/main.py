import os
import jwt
import csv
import io

from datetime import datetime, timedelta, timezone
from fastapi import Depends, FastAPI, HTTPException, Query, UploadFile, File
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

class ImportedRating(BaseModel):
    item: str = Field(min_length=1, max_length=255)
    category: str = Field(min_length=1, max_length=100)
    score: float = Field(ge=0, le=10)
    review: str | None = None


class ImportCommit(BaseModel):
    platform: str = Field(min_length=1, max_length=50)
    rows: list[ImportedRating] = Field(max_length=10000)


@app.get("/")
def home():
    return {"message": "Welcome to the Everything Reviews API!"}


@app.get("/health")
def health_check():
    return {"status": "healthy"}


# Retrieve ratings from the database

@app.get("/ratings")
def get_ratings(
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    category: str = Query(default="", max_length=100)
):
    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT
                    ratings.id,
                    ratings.user_id,
                    ratings.item_id,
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
                WHERE
                    :category = ''
                    OR LOWER(categories.name) = LOWER(:category)
                ORDER BY
                    ratings.created_at DESC,
                    ratings.id DESC
                LIMIT :limit
                OFFSET :offset
            """),
            {
                "category": category.strip(),
                "limit": limit,
                "offset": offset
            }
        )

        ratings = result.mappings().all()

    return [
        {
            **dict(rating),
            "score": float(rating["score"])
        }
        for rating in ratings
    ]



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

@app.post("/ratings")
def create_rating(
    rating: RatingCreate,
    current_user: dict = Depends(get_current_user)
):
    item_title = rating.item.strip()
    category_name = rating.category.strip()

    if not item_title or not category_name:
        raise HTTPException(
            status_code=400,
            detail="Item and category cannot be empty."
        )

    try:
        with engine.begin() as connection:
            # Find or create the category.
            category_result = connection.execute(
                text("""
                    INSERT INTO categories (name)
                    VALUES (:name)
                    ON CONFLICT (name)
                    DO UPDATE SET name = EXCLUDED.name
                    RETURNING id
                """),
                {"name": category_name}
            )

            category_id = category_result.scalar_one()

            # Find an existing item, ignoring capitalization and
            # leading/trailing whitespace.
            item_result = connection.execute(
                text("""
                    SELECT id
                    FROM items
                    WHERE category_id = :category_id
                      AND LOWER(TRIM(title)) = LOWER(TRIM(:title))
                    LIMIT 1
                """),
                {
                    "category_id": category_id,
                    "title": item_title
                }
            )

            item_id = item_result.scalar_one_or_none()

            # Create the item if it doesn't already exist.
            if item_id is None:
                item_result = connection.execute(
                    text("""
                        INSERT INTO items (title, category_id)
                        VALUES (:title, :category_id)
                        ON CONFLICT DO NOTHING
                        RETURNING id
                    """),
                    {
                        "title": item_title,
                        "category_id": category_id
                    }
                )

                item_id = item_result.scalar_one_or_none()

                # Another request may have created the same item
                # simultaneously. Retrieve that existing item.
                if item_id is None:
                    item_result = connection.execute(
                        text("""
                            SELECT id
                            FROM items
                            WHERE category_id = :category_id
                              AND LOWER(TRIM(title)) = LOWER(TRIM(:title))
                            LIMIT 1
                        """),
                        {
                            "category_id": category_id,
                            "title": item_title
                        }
                    )

                    item_id = item_result.scalar_one_or_none()

            if item_id is None:
                raise HTTPException(
                    status_code=500,
                    detail="Unable to find or create the catalog item."
                )

            # Save the rating under the authenticated user.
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


# Search users and return community discovery statistics
@app.get("/users/search")
def search_users(
    q: str = Query(default="", max_length=50),
    limit: int = Query(default=12, ge=1, le=50)
):
    search_term = q.strip()

    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT
                    users.id,
                    users.username,
                    COUNT(DISTINCT ratings.id) AS total_ratings,
                    ROUND(AVG(ratings.score), 1) AS average_score,

                    (
                        SELECT COUNT(*)
                        FROM follows
                        WHERE follows.followed_id = users.id
                    ) AS follower_count,

                    (
                        SELECT COUNT(*)
                        FROM follows
                        WHERE follows.follower_id = users.id
                    ) AS following_count

                FROM users

                LEFT JOIN ratings
                    ON ratings.user_id = users.id

                WHERE
                    :search_term = ''
                    OR LOWER(users.username)
                       LIKE '%' || LOWER(:search_term) || '%'

                GROUP BY users.id, users.username

                ORDER BY
                    total_ratings DESC,
                    follower_count DESC,
                    LOWER(users.username) ASC

                LIMIT :limit
            """),
            {
                "search_term": search_term,
                "limit": limit
            }
        )

        users = result.mappings().all()

    return [
        {
            "id": person["id"],
            "username": person["username"],
            "total_ratings": person["total_ratings"],
            "average_score": (
                float(person["average_score"])
                if person["average_score"] is not None
                else None
            ),
            "follower_count": person["follower_count"],
            "following_count": person["following_count"]
        }
        for person in users
    ]


@app.get("/users/{username}")
def get_user_profile(username: str):

    with engine.connect() as connection:

        # Find the user.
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

        # Retrieve all ratings made by this user.
        ratings_result = connection.execute(
            text("""
                SELECT
                    ratings.id,
                    items.id AS item_id,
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

        # Count followers and following.
        follower_count = connection.execute(
            text("""
                SELECT COUNT(*)
                FROM follows
                WHERE followed_id = :user_id
            """),
            {"user_id": user["id"]}
        ).scalar_one()

        following_count = connection.execute(
            text("""
                SELECT COUNT(*)
                FROM follows
                WHERE follower_id = :user_id
            """),
            {"user_id": user["id"]}
        ).scalar_one()

    # Calculate profile statistics.
    category_counts = {}

    for rating in ratings:
        category = rating["category"]
        category_counts[category] = category_counts.get(category, 0) + 1

        # Convert database Decimal values to regular floats.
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
            "category_counts": category_counts,
            "follower_count": follower_count,
            "following_count": following_count
        },
        "ratings": ratings
    }
# Compare the current user's taste with another user's ratings
@app.get("/users/{username}/compare")
def compare_users(
    username: str,
    current_user: dict = Depends(get_current_user)
):
    with engine.connect() as connection:

        # Find the user being compared
        target = connection.execute(
            text("""
                SELECT id, username
                FROM users
                WHERE LOWER(username) = LOWER(:username)
            """),
            {"username": username.strip()}
        ).mappings().first()

        if target is None:
            raise HTTPException(
                status_code=404,
                detail="User not found."
            )

        if target["id"] == current_user["id"]:
            raise HTTPException(
                status_code=400,
                detail="You cannot compare your taste with yourself."
            )

        # Find every item both users have rated
        result = connection.execute(
            text("""
                SELECT
                    i.id AS item_id,
                    i.title AS item_title,
                    c.name AS category,
                    my.score AS my_score,
                    their.score AS their_score,
                    ABS(my.score - their.score) AS difference,
                    my.review AS my_review,
                    their.review AS their_review
                FROM ratings my
                JOIN ratings their
                    ON their.item_id = my.item_id
                    AND their.user_id = :target_id
                JOIN items i
                    ON i.id = my.item_id
                JOIN categories c
                    ON c.id = i.category_id
                WHERE my.user_id = :current_user_id
                ORDER BY
                    ABS(my.score - their.score) ASC,
                    i.title ASC
            """),
            {
                "current_user_id": current_user["id"],
                "target_id": target["id"]
            }
        )

        shared_items = result.mappings().all()

    # Convert database numeric values to regular floats
    comparisons = [
        {
            "item_id": item["item_id"],
            "item_title": item["item_title"],
            "category": item["category"],
            "my_score": float(item["my_score"]),
            "their_score": float(item["their_score"]),
            "difference": round(float(item["difference"]), 1),
            "my_review": item["my_review"],
            "their_review": item["their_review"]
        }
        for item in shared_items
    ]

    shared_count = len(comparisons)

    if shared_count:
        average_difference = sum(
            item["difference"] for item in comparisons
        ) / shared_count

        compatibility = round(
            max(0, min(100, (1 - average_difference / 10) * 100))
        )

        my_average = round(
            sum(item["my_score"] for item in comparisons) / shared_count,
            1
        )

        their_average = round(
            sum(item["their_score"] for item in comparisons) / shared_count,
            1
        )
    else:
        average_difference = None
        compatibility = None
        my_average = None
        their_average = None

    # Closest scores first
    agreements = sorted(
        comparisons,
        key=lambda item: (item["difference"], item["item_title"].lower())
    )[:5]

    # Most different scores first
    disagreements = sorted(
        comparisons,
        key=lambda item: (-item["difference"], item["item_title"].lower())
    )[:5]

    # Items both users rated at least 8/10
    shared_favorites = [
        item for item in comparisons
        if item["my_score"] >= 8 and item["their_score"] >= 8
    ]

    shared_favorites.sort(
        key=lambda item: (
            -(item["my_score"] + item["their_score"]),
            item["item_title"].lower()
        )
    )

    return {
        "current_user": {
            "id": current_user["id"],
            "username": current_user["username"]
        },
        "compared_user": {
            "id": target["id"],
            "username": target["username"]
        },
        "stats": {
            "shared_count": shared_count,
            "compatibility": compatibility,
            "average_difference": (
                round(average_difference, 1)
                if average_difference is not None
                else None
            ),
            "my_average": my_average,
            "their_average": their_average,
            "agreements_count": sum(
                1 for item in comparisons
                if item["difference"] <= 1
            ),
            "disagreements_count": sum(
                1 for item in comparisons
                if item["difference"] >= 4
            ),
            "shared_favorites_count": len(shared_favorites)
        },
        "agreements": agreements,
        "disagreements": disagreements,
        "shared_favorites": shared_favorites,
        "all_comparisons": comparisons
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


@app.get("/items/popular")
def get_popular_items(limit: int = 12):
    """
    Return the most-rated items in the catalog.
    """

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
                JOIN ratings r
                    ON r.item_id = i.id
                GROUP BY i.id, i.title, c.name
                ORDER BY
                    COUNT(r.id) DESC,
                    AVG(r.score) DESC,
                    i.title ASC
                LIMIT :limit
            """),
            {"limit": limit}
        )

        items = result.mappings().all()

    return [
        {
            "id": item["id"],
            "title": item["title"],
            "category": item["category"],
            "average_score": float(item["average_score"]),
            "rating_count": item["rating_count"]
        }
        for item in items
    ]



@app.get("/items/{item_id}")
def get_item(item_id: int):
    """
    Retrieve an item's details, ratings, score distribution,
    review count, and related items.
    """

    with engine.connect() as connection:

        # Get the item's main statistics.
        item_result = connection.execute(
            text("""
                SELECT
                    i.id,
                    i.title,
                    i.description,
                    c.name AS category,
                    ROUND(AVG(r.score), 1) AS average_score,
                    COUNT(r.id) AS rating_count,
                    COUNT(r.id) FILTER (
                        WHERE r.review IS NOT NULL
                        AND TRIM(r.review) <> ''
                    ) AS review_count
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

        # Retrieve all ratings for this item.
        ratings_result = connection.execute(
            text("""
                SELECT
                    r.id,
                    r.user_id,
                    r.score,
                    r.review,
                    r.created_at,
                    u.username
                FROM ratings r
                JOIN users u
                    ON u.id = r.user_id
                WHERE r.item_id = :item_id
                ORDER BY
                    r.created_at DESC,
                    r.id DESC
            """),
            {"item_id": item_id}
        )

        ratings = ratings_result.mappings().all()

        # Count ratings in each whole-number score bucket.
        distribution_result = connection.execute(
            text("""
                SELECT
                    buckets.score_bucket,
                    COUNT(r.id) AS rating_count
                FROM generate_series(0, 10) AS buckets(score_bucket)
                LEFT JOIN ratings r
                    ON r.item_id = :item_id
                    AND FLOOR(r.score) = buckets.score_bucket
                GROUP BY buckets.score_bucket
                ORDER BY buckets.score_bucket
            """),
            {"item_id": item_id}
        )

        score_distribution = [
            {
                "score": row["score_bucket"],
                "count": row["rating_count"]
            }
            for row in distribution_result.mappings().all()
        ]

        # Find other rated items in the same category.
        related_result = connection.execute(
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
                JOIN ratings r
                    ON r.item_id = i.id
                WHERE
                    i.category_id = (
                        SELECT category_id
                        FROM items
                        WHERE id = :item_id
                    )
                    AND i.id <> :item_id
                GROUP BY
                    i.id,
                    i.title,
                    c.name
                ORDER BY
                    COUNT(r.id) DESC,
                    AVG(r.score) DESC,
                    i.title ASC
                LIMIT 6
            """),
            {"item_id": item_id}
        )

        related_items = related_result.mappings().all()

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
            "rating_count": item["rating_count"],
            "review_count": item["review_count"]
        },
        "ratings": [
            {
                "id": rating["id"],
                "user_id": rating["user_id"],
                "username": rating["username"],
                "score": float(rating["score"]),
                "review": rating["review"],
                "created_at": rating["created_at"]
            }
            for rating in ratings
        ],
        "score_distribution": score_distribution,
        "related_items": [
            {
                "id": related["id"],
                "title": related["title"],
                "category": related["category"],
                "average_score": float(related["average_score"]),
                "rating_count": related["rating_count"]
            }
            for related in related_items
        ]
    }



@app.post("/users/{username}/follow")
def follow_user(
    username: str,
    current_user: dict = Depends(get_current_user)
):
    """Follow another user."""

    with engine.begin() as connection:
        target = connection.execute(
            text("""
                SELECT id, username
                FROM users
                WHERE LOWER(username) = LOWER(:username)
            """),
            {"username": username}
        ).mappings().first()

        if target is None:
            raise HTTPException(
                status_code=404,
                detail="User not found."
            )

        if target["id"] == current_user["id"]:
            raise HTTPException(
                status_code=400,
                detail="You cannot follow yourself."
            )

        connection.execute(
            text("""
                INSERT INTO follows (follower_id, followed_id)
                VALUES (:follower_id, :followed_id)
                ON CONFLICT (follower_id, followed_id) DO NOTHING
            """),
            {
                "follower_id": current_user["id"],
                "followed_id": target["id"]
            }
        )

    return {
        "message": f"You are now following {target['username']}.",
        "following": True
    }


@app.delete("/users/{username}/follow")
def unfollow_user(
    username: str,
    current_user: dict = Depends(get_current_user)
):
    """Unfollow another user."""

    with engine.begin() as connection:
        target = connection.execute(
            text("""
                SELECT id
                FROM users
                WHERE LOWER(username) = LOWER(:username)
            """),
            {"username": username}
        ).mappings().first()

        if target is None:
            raise HTTPException(
                status_code=404,
                detail="User not found."
            )

        connection.execute(
            text("""
                DELETE FROM follows
                WHERE follower_id = :follower_id
                AND followed_id = :followed_id
            """),
            {
                "follower_id": current_user["id"],
                "followed_id": target["id"]
            }
        )

    return {"message": "Successfully unfollowed user.", "following": False}


@app.get("/users/{username}/follow-status")
def get_follow_status(
    username: str,
    current_user: dict = Depends(get_current_user)
):
    """Check whether the current user follows another user."""

    with engine.connect() as connection:
        target = connection.execute(
            text("""
                SELECT id
                FROM users
                WHERE LOWER(username) = LOWER(:username)
            """),
            {"username": username}
        ).mappings().first()

        if target is None:
            raise HTTPException(
                status_code=404,
                detail="User not found."
            )

        following = False

        if target["id"] != current_user["id"]:
            following = connection.execute(
                text("""
                    SELECT EXISTS (
                        SELECT 1
                        FROM follows
                        WHERE follower_id = :follower_id
                        AND followed_id = :followed_id
                    )
                """),
                {
                    "follower_id": current_user["id"],
                    "followed_id": target["id"]
                }
            ).scalar()

    return {
        "following": bool(following),
        "is_self": target["id"] == current_user["id"]
    }


@app.get("/users/{username}/followers")
def get_user_followers(username: str):
    with engine.connect() as connection:
        user_result = connection.execute(
            text("""
                SELECT id
                FROM users
                WHERE LOWER(username) = LOWER(:username)
            """),
            {"username": username.strip()}
        )

        profile_user = user_result.mappings().first()

        if profile_user is None:
            raise HTTPException(
                status_code=404,
                detail="User not found."
            )

        result = connection.execute(
            text("""
                SELECT
                    users.id,
                    users.username
                FROM follows
                JOIN users
                    ON follows.follower_id = users.id
                WHERE follows.followed_id = :user_id
                ORDER BY LOWER(users.username)
            """),
            {"user_id": profile_user["id"]}
        )

        return [dict(row) for row in result.mappings().all()]


@app.get("/users/{username}/following")
def get_user_following(username: str):
    with engine.connect() as connection:
        user_result = connection.execute(
            text("""
                SELECT id
                FROM users
                WHERE LOWER(username) = LOWER(:username)
            """),
            {"username": username.strip()}
        )

        profile_user = user_result.mappings().first()

        if profile_user is None:
            raise HTTPException(
                status_code=404,
                detail="User not found."
            )

        result = connection.execute(
            text("""
                SELECT
                    users.id,
                    users.username
                FROM follows
                JOIN users
                    ON follows.followed_id = users.id
                WHERE follows.follower_id = :user_id
                ORDER BY LOWER(users.username)
            """),
            {"user_id": profile_user["id"]}
        )

        return [dict(row) for row in result.mappings().all()]




@app.get("/feed")
def get_personalized_feed(
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    category: str = Query(default="", max_length=100),
    current_user: dict = Depends(get_current_user)
):
    """Return ratings from the current user and people they follow."""

    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT
                    r.id,
                    r.user_id,
                    u.username,
                    i.id AS item_id,
                    i.title AS item_title,
                    i.title AS item,
                    c.name AS category,
                    r.score,
                    r.review,
                    r.created_at
                FROM ratings r
                JOIN users u ON u.id = r.user_id
                JOIN items i ON i.id = r.item_id
                JOIN categories c ON c.id = i.category_id
                WHERE
                    (
                        r.user_id = :user_id
                        OR r.user_id IN (
                            SELECT followed_id
                            FROM follows
                            WHERE follower_id = :user_id
                        )
                    )
                    AND (
                        :category = ''
                        OR LOWER(c.name) = LOWER(:category)
                    )
                ORDER BY
                    r.created_at DESC,
                    r.id DESC
                LIMIT :limit
                OFFSET :offset
            """),
            {
                "user_id": current_user["id"],
                "category": category.strip(),
                "limit": limit,
                "offset": offset
            }
        )

        ratings = result.mappings().all()

    return [
        {
            **dict(rating),
            "score": float(rating["score"])
        }
        for rating in ratings
    ]

# ==========================================
# SPRINT 5: EXTERNAL PLATFORM IMPORTS
# ==========================================

def clean_csv_value(value):
    """Convert CSV values into clean strings."""
    if value is None:
        return ""
    return str(value).strip()


def normalize_csv_headers(fieldnames):
    """Normalize CSV headers while preserving their original names."""
    return {
        " ".join(
            header.replace("\ufeff", "").strip().lower().split()
        ): header
        for header in fieldnames
        if header
    }


def read_import_csv(file_contents):
    """Decode a CSV and return its reader and normalized headers."""
    try:
        decoded = file_contents.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(
            status_code=400,
            detail="The CSV file must use UTF-8 encoding."
        )

    reader = csv.DictReader(io.StringIO(decoded, newline=""))

    if not reader.fieldnames:
        raise HTTPException(
            status_code=400,
            detail="The CSV file does not contain column headers."
        )

    return reader, normalize_csv_headers(reader.fieldnames)


def parse_import_rating(value):
    """Convert a source rating from 0-5 to EVERYTHING.'s 0-10 scale."""
    cleaned = clean_csv_value(value)

    if not cleaned:
        return None, "No rating was supplied."

    try:
        original_score = float(cleaned)
    except ValueError:
        return None, "Rating is not a valid number."

    if original_score == 0:
        return None, "Unrated entries are not imported."

    if not 0 < original_score <= 5:
        return None, "Rating must be greater than 0 and no greater than 5."

    return original_score * 2, None


def parse_goodreads_csv(file_contents, filename):
    """Parse a Goodreads library export."""
    reader, headers = read_import_csv(file_contents)

    required = ["title", "my rating"]

    if not all(column in headers for column in required):
        raise HTTPException(
            status_code=400,
            detail=(
                f"{filename} is not a supported Goodreads export. "
                "Expected Title and My Rating columns."
            )
        )

    title_column = headers["title"]
    score_column = headers["my rating"]
    review_column = headers.get("my review")

    parsed_rows = []
    skipped_rows = []

    for row_number, row in enumerate(reader, start=2):
        title = clean_csv_value(row.get(title_column))

        if not title:
            skipped_rows.append({
                "source_file": filename,
                "row_number": row_number,
                "reason": "Missing title."
            })
            continue

        score, rating_error = parse_import_rating(row.get(score_column))

        if rating_error:
            skipped_rows.append({
                "source_file": filename,
                "row_number": row_number,
                "reason": rating_error
            })
            continue

        review = (
            clean_csv_value(row.get(review_column))
            if review_column else ""
        )

        parsed_rows.append({
            "item": title,
            "category": "Book",
            "score": score,
            "review": review or None,
            "row_number": row_number,
            "source_file": filename
        })

    return parsed_rows, skipped_rows


def parse_letterboxd_files(files):
    """
    Parse and combine Letterboxd ratings and reviews CSV files.

    Reviews take priority when the same film appears in both files.
    Films are matched by Letterboxd URI, with title/year as a fallback.
    """
    candidates = []
    skipped_rows = []

    for filename, file_contents in files:
        reader, headers = read_import_csv(file_contents)

        required = ["name", "rating"]

        if not all(column in headers for column in required):
            raise HTTPException(
                status_code=400,
                detail=(
                    f"{filename} is not a supported Letterboxd CSV. "
                    "Expected Name and Rating columns."
                )
            )

        title_column = headers["name"]
        score_column = headers["rating"]
        uri_column = headers.get("letterboxd uri")
        year_column = headers.get("year")
        review_column = headers.get("review")

        for row_number, row in enumerate(reader, start=2):
            title = clean_csv_value(row.get(title_column))

            if not title:
                skipped_rows.append({
                    "source_file": filename,
                    "row_number": row_number,
                    "reason": "Missing title."
                })
                continue

            score, rating_error = parse_import_rating(row.get(score_column))

            if rating_error:
                skipped_rows.append({
                    "source_file": filename,
                    "row_number": row_number,
                    "reason": rating_error
                })
                continue

            review = (
                clean_csv_value(row.get(review_column))
                if review_column else ""
            )

            uri = (
                clean_csv_value(row.get(uri_column)).lower()
                if uri_column else ""
            )

            year = (
                clean_csv_value(row.get(year_column))
                if year_column else ""
            )

            normalized_title = " ".join(title.casefold().split())

            candidates.append({
                "item": title,
                "category": "Movie",
                "score": score,
                "review": review or None,
                "row_number": row_number,
                "source_file": filename,
                "_uri": uri,
                "_title_key": (
                    normalized_title,
                    year
                ) if year else (normalized_title, ""),
                "_has_review_column": review_column is not None
            })

    # Process review-bearing rows first so their text is preserved.
    candidates.sort(
        key=lambda row: (
            not bool(row["review"]),
            not row["_has_review_column"]
        )
    )

    merged = {}
    aliases = {}

    for row in candidates:
        uri = row["_uri"]
        title_key = row["_title_key"]

        possible_keys = []

        if uri:
            possible_keys.append(("uri", uri))

        possible_keys.append(("title", *title_key))

        existing_key = next(
            (
                aliases[key]
                for key in possible_keys
                if key in aliases
            ),
            None
        )

        if existing_key is None:
            canonical_key = (
                ("uri", uri)
                if uri
                else ("title", *title_key)
            )

            merged[canonical_key] = row

            if uri:
                aliases[("uri", uri)] = canonical_key

            aliases[("title", *title_key)] = canonical_key

        else:
            existing = merged[existing_key]

            # Prefer the review-bearing version of a matching film.
            if row["review"]:
                existing["review"] = row["review"]

            if row["_has_review_column"]:
                existing["score"] = row["score"]

            source_files = existing.setdefault(
                "_source_files",
                [existing["source_file"]]
            )

            if row["source_file"] not in source_files:
                source_files.append(row["source_file"])

            if uri:
                aliases[("uri", uri)] = existing_key

    parsed_rows = []

    for row in merged.values():
        row["source_file"] = ", ".join(
            row.get("_source_files", [row["source_file"]])
        )

        row.pop("_uri", None)
        row.pop("_title_key", None)
        row.pop("_has_review_column", None)
        row.pop("_source_files", None)

        parsed_rows.append(row)

    return parsed_rows, skipped_rows


def parse_import_files(files, platform):
    """Parse one or more uploaded files for a supported platform."""

    if platform == "letterboxd":
        return parse_letterboxd_files(files)

    if platform == "goodreads":
        if len(files) != 1:
            raise HTTPException(
                status_code=400,
                detail="Please select exactly one Goodreads CSV file."
            )

        return parse_goodreads_csv(files[0][1], files[0][0])

    raise HTTPException(
        status_code=400,
        detail="Unsupported import platform."
    )


@app.post("/imports/preview")
def preview_import(
    platform: str = Query(...),
    files: list[UploadFile] = File(...),
    current_user: dict = Depends(get_current_user)
):
    """Preview one or more CSV files without changing the database."""

    platform = platform.strip().lower()

    if platform not in ["letterboxd", "goodreads"]:
        raise HTTPException(
            status_code=400,
            detail="Unsupported import platform."
        )

    if not files:
        raise HTTPException(
            status_code=400,
            detail="Please select at least one CSV file."
        )

    if len(files) > 5:
        raise HTTPException(
            status_code=400,
            detail="Please select no more than 5 CSV files."
        )

    uploaded_files = []
    total_size = 0

    for file in files:
        filename = file.filename or ""

        if not filename.lower().endswith(".csv"):
            raise HTTPException(
                status_code=400,
                detail=f"{filename or 'A selected file'} is not a CSV file."
            )

        file_contents = file.file.read()

        if len(file_contents) > 10 * 1024 * 1024:
            raise HTTPException(
                status_code=400,
                detail=f"{filename} exceeds the 10 MB file limit."
            )

        total_size += len(file_contents)

        if total_size > 25 * 1024 * 1024:
            raise HTTPException(
                status_code=400,
                detail="The combined upload cannot exceed 25 MB."
            )

        uploaded_files.append((filename, file_contents))

    parsed_rows, skipped_rows = parse_import_files(
        uploaded_files,
        platform
    )

    if len(parsed_rows) > 10000:
        raise HTTPException(
            status_code=400,
            detail="Please limit each import to 10,000 rated items."
        )

    seen_in_file = set()
    preview_rows = []

    with engine.connect() as connection:

        for row in parsed_rows:
            normalized_title = " ".join(
                row["item"].strip().casefold().split()
            )

            key = (row["category"].casefold(), normalized_title)

            if key in seen_in_file:
                status = "duplicate_in_file"
            else:
                seen_in_file.add(key)

                existing = connection.execute(
                    text("""
                        SELECT EXISTS (
                            SELECT 1
                            FROM ratings r
                            JOIN items i ON i.id = r.item_id
                            JOIN categories c ON c.id = i.category_id
                            WHERE r.user_id = :user_id
                              AND LOWER(c.name) = LOWER(:category)
                              AND LOWER(TRIM(i.title)) = LOWER(TRIM(:title))
                        )
                    """),
                    {
                        "user_id": current_user["id"],
                        "category": row["category"],
                        "title": row["item"]
                    }
                ).scalar()

                status = (
                    "already_rated"
                    if existing
                    else "ready"
                )

            preview_rows.append({
                **row,
                "status": status
            })

    return {
        "platform": platform,
        "total_rows": len(preview_rows),
        "ready_count": sum(
            1 for row in preview_rows
            if row["status"] == "ready"
        ),
        "already_rated_count": sum(
            1 for row in preview_rows
            if row["status"] == "already_rated"
        ),
        "duplicate_in_file_count": sum(
            1 for row in preview_rows
            if row["status"] == "duplicate_in_file"
        ),
        "skipped_count": len(skipped_rows),
        "rows": preview_rows,
        "skipped_rows": skipped_rows
    }

@app.post("/imports/commit")
def commit_import(
    imported: ImportCommit,
    current_user: dict = Depends(get_current_user)
):
    """Save validated imported ratings without overwriting existing ones."""

    platform = imported.platform.strip().lower()

    if platform not in ["letterboxd", "goodreads"]:
        raise HTTPException(
            status_code=400,
            detail="Unsupported import platform."
        )

    imported_count = 0
    skipped_count = 0
    seen_in_batch = set()

    with engine.begin() as connection:

        for row in imported.rows:

            title = row.item.strip()
            category_name = row.category.strip()

            key = (category_name.lower(), title.lower())

            if key in seen_in_batch:
                skipped_count += 1
                continue

            seen_in_batch.add(key)

            # Find the category, ignoring capitalization.
            category_id = connection.execute(
                text("""
                    SELECT id
                    FROM categories
                    WHERE LOWER(name) = LOWER(:name)
                    LIMIT 1
                """),
                {"name": category_name}
            ).scalar_one_or_none()

            if category_id is None:
                category_id = connection.execute(
                    text("""
                        INSERT INTO categories (name)
                        VALUES (:name)
                        ON CONFLICT (name) DO NOTHING
                        RETURNING id
                    """),
                    {"name": category_name}
                ).scalar_one_or_none()

            if category_id is None:
                category_id = connection.execute(
                    text("""
                        SELECT id
                        FROM categories
                        WHERE LOWER(name) = LOWER(:name)
                        LIMIT 1
                    """),
                    {"name": category_name}
                ).scalar_one()

            # Find or create the catalog item.
            item_id = connection.execute(
                text("""
                    SELECT id
                    FROM items
                    WHERE category_id = :category_id
                      AND LOWER(TRIM(title)) = LOWER(TRIM(:title))
                    LIMIT 1
                """),
                {
                    "category_id": category_id,
                    "title": title
                }
            ).scalar_one_or_none()

            if item_id is None:
                item_id = connection.execute(
                    text("""
                        INSERT INTO items (title, category_id)
                        VALUES (:title, :category_id)
                        RETURNING id
                    """),
                    {
                        "title": title,
                        "category_id": category_id
                    }
                ).scalar_one()

            # Insert only if this user has not already rated the item.
            inserted = connection.execute(
                text("""
                    INSERT INTO ratings (
                        user_id,
                        item_id,
                        score,
                        review
                    )
                    VALUES (
                        :user_id,
                        :item_id,
                        :score,
                        :review
                    )
                    ON CONFLICT (user_id, item_id) DO NOTHING
                    RETURNING id
                """),
                {
                    "user_id": current_user["id"],
                    "item_id": item_id,
                    "score": row.score,
                    "review": row.review
                }
            ).scalar_one_or_none()

            if inserted is not None:
                imported_count += 1
            else:
                skipped_count += 1

    return {
        "message": "Import completed.",
        "platform": platform,
        "imported_count": imported_count,
        "skipped_count": skipped_count
    }
