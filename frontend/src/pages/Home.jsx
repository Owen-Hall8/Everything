
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const API_URL = "http://127.0.0.1:8000";
const PAGE_SIZE = 20;

function Home() {
  const [ratings, setRatings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { user, token, isLoggedIn, logout } = useAuth();

  const [selectedCategory, setSelectedCategory] = useState("All");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [feedMode, setFeedMode] = useState("Everyone");
  const activeFeedMode = isLoggedIn ? feedMode : "Everyone";
  const [editingRatingId, setEditingRatingId] = useState(null);
  const [editScore, setEditScore] = useState("");
  const [editReview, setEditReview] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [deletingRatingId, setDeletingRatingId] = useState(null);
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");

  const categories = [
    "All",
    "Movie",
    "Book",
    "Restaurant",
    "Food & Drink",
    "Music",
    "Video Game",
    "Product",
    "Other",
  ];

  const filteredRatings =
    selectedCategory === "All"
      ? ratings
      : ratings.filter(
          (rating) => rating.category === selectedCategory
        );

  


const fetchRatings = useCallback(async () => {
  setLoading(true);
  setError("");
  setHasMore(false);

  try {
    const endpoint =
      activeFeedMode === "Following"
        ? `${API_URL}/feed`
        : `${API_URL}/ratings`;

    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: "0",
    });

    if (selectedCategory !== "All") {
      params.set("category", selectedCategory);
    }

    const response = await fetch(
      `${endpoint}?${params.toString()}`,
      {
        headers:
          activeFeedMode === "Following"
            ? { Authorization: `Bearer ${token}` }
            : {},
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Could not load ratings.");
    }

    setRatings(data);
    setHasMore(data.length === PAGE_SIZE);
  } catch (err) {
    setError(err.message || "Something went wrong.");
  } finally {
    setLoading(false);
  }
}, [activeFeedMode, token, selectedCategory]);


useEffect(() => {
  fetchRatings();
}, [fetchRatings]);


const fetchMoreRatings = useCallback(async () => {
  if (!hasMore || loadingMore || loading) return;

  setLoadingMore(true);
  setActionError("");

  try {
    const endpoint =
      activeFeedMode === "Following"
        ? `${API_URL}/feed`
        : `${API_URL}/ratings`;

    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: String(ratings.length),
    });

    if (selectedCategory !== "All") {
      params.set("category", selectedCategory);
    }

    const response = await fetch(
      `${endpoint}?${params.toString()}`,
      {
        headers:
          activeFeedMode === "Following"
            ? { Authorization: `Bearer ${token}` }
            : {},
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Could not load more ratings.");
    }

    setRatings((previous) => [...previous, ...data]);
    setHasMore(data.length === PAGE_SIZE);
  } catch (err) {
    setActionError(err.message || "Could not load more ratings.");
  } finally {
    setLoadingMore(false);
  }
}, [
  activeFeedMode,
  token,
  selectedCategory,
  ratings.length,
  hasMore,
  loadingMore,
  loading,
]);



  function formatDate(dateString) {
    const date = new Date(dateString);
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);

    if (seconds < 60) return "Just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;

    return date.toLocaleDateString();
  }

  function startEditing(rating) {
    setEditingRatingId(rating.id);
    setEditScore(String(rating.score));
    setEditReview(rating.review || "");
    setActionError("");
    setActionSuccess("");
  }

  function cancelEditing() {
    setEditingRatingId(null);
    setEditScore("");
    setEditReview("");
    setActionError("");
  }

  async function saveRating(ratingId) {
    const score = Number(editScore);

    if (
      editScore.trim() === "" ||
      !Number.isFinite(score) ||
      score < 0 ||
      score > 10
    ) {
      setActionError("Please enter a score between 0 and 10.");
      return;
    }

    if (!token) {
      setActionError("Please log in again to edit your rating.");
      return;
    }

    setIsSaving(true);
    setActionError("");
    setActionSuccess("");

    try {
      const response = await fetch(`${API_URL}/ratings/${ratingId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          score,
          review: editReview,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Could not update rating.");
      }

      setEditingRatingId(null);
      setActionSuccess("Rating updated successfully.");
      await fetchRatings();
    } catch (err) {
      setActionError(err.message || "Something went wrong.");
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteRating(ratingId) {
    const confirmed = window.confirm(
      "Are you sure you want to permanently delete this rating?"
    );

    if (!confirmed) return;

    if (!token) {
      setActionError("Please log in again to delete your rating.");
      return;
    }

    setDeletingRatingId(ratingId);
    setActionError("");
    setActionSuccess("");

    try {
      const response = await fetch(`${API_URL}/ratings/${ratingId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Could not delete rating.");
      }

      if (editingRatingId === ratingId) {
        cancelEditing();
      }

      setActionSuccess("Rating deleted successfully.");
      await fetchRatings();
    } catch (err) {
      setActionError(err.message || "Something went wrong.");
    } finally {
      setDeletingRatingId(null);
    }
  }

  return (
    <div className="app">

      <main className="home-content">
        <section className="welcome">
          <div className="welcome-text">
            <span className="eyebrow">YOUR WORLD, YOUR RATINGS</span>
            <h1>Discover what everyone loves.</h1>
            <p>
              Movies, books, restaurants, music, and everything in between.
              Keep track of what you love and discover your next favorite.
            </p>

            <Link to="/add" className="primary-button">
              + Add a Rating
            </Link>

            <Link to="/people" className="people-home-link">
              Find People →
            </Link>
          </div>

          <div className="welcome-decoration">
            <div className="decoration-circle">
              <span>10</span>
              <small>OUT OF 10</small>
            </div>
            <span className="decoration-caption">
              Everything is worth rating.
            </span>
          </div>
        </section>

        <section className="feed" id="explore">
          <div className="feed-heading">
            <div>
              <span className="eyebrow">THE COMMUNITY</span>
              <h2>
                {activeFeedMode === "Following"
                  ? "Following"
                  : "Recent Activity"}
              </h2>

              <p>
                {activeFeedMode === "Following"
                  ? "Ratings from you and people you follow."
                  : "See what's being rated across the community."}
              </p>
            </div>

            <button
              className="refresh-button"
              onClick={fetchRatings}
              disabled={loading}
            >
              ↻ Refresh
            </button>
          </div>
          {isLoggedIn && (
            <div className="feed-mode-switch">
              <button
                className={activeFeedMode === "Following" ? "active" : ""}
                onClick={() => setFeedMode("Following")}
              >
                Following
              </button>

              <button
                className={activeFeedMode === "Everyone" ? "active" : ""}
                onClick={() => setFeedMode("Everyone")}
              >
                Everyone
              </button>
            </div>
          )}

          <div className="category-filters">
            {categories.map((category) => (
              <button
                key={category}
                className={`category-filter ${
                  selectedCategory === category ? "active" : ""
                }`}
                onClick={() => setSelectedCategory(category)}
              >
                {category === "All" ? "All Ratings" : category}
              </button>
            ))}
          </div>

          {actionError && (
            <p className="rating-action-error">{actionError}</p>
          )}

          {actionSuccess && (
            <p className="rating-action-success">{actionSuccess}</p>
          )}

          {loading && (
            <div className="feed-message">Loading ratings...</div>
          )}

          {error && (
            <div className="feed-message error-message">
              {error}
              <button onClick={fetchRatings}>Try again</button>
            </div>
          )}
          {!loading && !error && ratings.length === 0 && (
            <div className="empty-feed">
              <div className="empty-icon">✦</div>

              <h3>
                {selectedCategory !== "All"
                  ? `No ${selectedCategory} ratings yet.`
                  : activeFeedMode === "Following"
                    ? "Your following feed is quiet."
                    : "Your feed is waiting."}
              </h3>

              <p>
                {selectedCategory !== "All"
                  ? "Try another category or view all activity."
                  : activeFeedMode === "Following"
                    ? "Discover more people to follow and their ratings will show up here."
                    : "Be the first to share something you've watched, read, eaten, played, or experienced."}
              </p>

              {selectedCategory !== "All" ? (
                <button
                  className="primary-button"
                  onClick={() => setSelectedCategory("All")}
                >
                  Show All Ratings
                </button>
              ) : activeFeedMode === "Following" ? (
                <Link to="/people" className="primary-button">
                  Discover People
                </Link>
              ) : (
                <Link to="/add" className="primary-button">
                  Add Your First Rating
                </Link>
              )}
            </div>
          )}


          {!loading && !error && filteredRatings.length === 0 && ratings.length > 0 && (
            <div className="feed-message">
              No ratings found in this category yet.
            </div>
          )}

          {!loading && !error && filteredRatings.length > 0 && (
            <div className="rating-list">
              {filteredRatings.map((rating) => {
                const isOwnRating =
                  isLoggedIn &&
                  user?.username?.toLowerCase() ===
                    rating.username?.toLowerCase();

                const isEditing = editingRatingId === rating.id;

                return (
                  <article className="rating-card" key={rating.id}>
                    <div className="rating-card-top">
                      <Link
                        to={`/users/${encodeURIComponent(rating.username)}`}
                        className="user-avatar-link"
                        aria-label={`View ${rating.username}'s profile`}
                      >
                        <div className="user-avatar">
                          {rating.username?.charAt(0).toUpperCase() || "?"}
                        </div>
                      </Link>

                      <div className="rating-user">
                        <Link
                          to={`/users/${encodeURIComponent(rating.username)}`}
                          className="rating-username"
                        >
                          {rating.username}
                        </Link>

                        <span>
                          rated something · {formatDate(rating.created_at)}
                        </span>
                      </div>

                      <span className="category-tag">
                        {rating.category}
                      </span>
                    </div>

                    <div className="rating-card-body">
                      <div>
                        <h3>
                          <Link
                            to={`/items/${rating.item_id}`}
                            className="rating-item-link"
                          >
                            {rating.item_title || rating.item}
                          </Link>
                        </h3>

                        {!isEditing && rating.review && (
                          <p className="rating-review">
                            "{rating.review}"
                          </p>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="rating-score">
                          <strong>{Number(rating.score).toFixed(1)}</strong>
                          <span>/ 10</span>
                        </div>
                      )}
                    </div>

                    {isEditing && (
                      <div className="rating-edit-form">
                        <label>
                          Score (0–10)
                          <input
                            type="number"
                            min="0"
                            max="10"
                            step="0.1"
                            value={editScore}
                            onChange={(e) => setEditScore(e.target.value)}
                          />
                        </label>

                        <label>
                          Review
                          <textarea
                            rows="4"
                            value={editReview}
                            onChange={(e) => setEditReview(e.target.value)}
                            placeholder="Write your thoughts..."
                          />
                        </label>

                        <div className="rating-edit-actions">
                          <button
                            className="save-rating-button"
                            onClick={() => saveRating(rating.id)}
                            disabled={isSaving}
                          >
                            {isSaving ? "Saving..." : "Save changes"}
                          </button>

                          <button
                            className="cancel-rating-button"
                            onClick={cancelEditing}
                            disabled={isSaving}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {isOwnRating && !isEditing && (
                      <div className="rating-management-actions">
                        <button
                          className="edit-rating-button"
                          onClick={() => startEditing(rating)}
                        >
                          Edit
                        </button>

                        <button
                          className="delete-rating-button"
                          onClick={() => deleteRating(rating.id)}
                          disabled={deletingRatingId === rating.id}
                        >
                          {deletingRatingId === rating.id
                            ? "Deleting..."
                            : "Delete"}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          {hasMore && (
            <div className="feed-load-more-container">
              <button
                className="feed-load-more"
                onClick={fetchMoreRatings}
                disabled={loadingMore}
              >
                {loadingMore ? "Loading..." : "Load More Ratings"}
              </button>
            </div>
          )}

          {!hasMore && ratings.length > 0 && (
            <p className="feed-end-message">
              You're all caught up.
            </p>
          )}
        </section>
      </main>

      <footer className="site-footer">
        <Link to="/" className="logo">EVERYTHING.</Link>
        <span>A place for everything worth rating.</span>
      </footer>
    </div>
  );
}

export default Home;
