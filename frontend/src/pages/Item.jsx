
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const API_URL = "http://127.0.0.1:8000";

function formatDate(date) {
  return new Date(date).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function Item() {
  const { itemId } = useParams();
  const { user, token, isLoggedIn, authLoading } = useAuth();

  const [item, setItem] = useState(null);
  const [ratings, setRatings] = useState([]);
  const [scoreDistribution, setScoreDistribution] = useState([]);
  const [relatedItems, setRelatedItems] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [score, setScore] = useState("8.0");
  const [review, setReview] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");

  const [sortBy, setSortBy] = useState("newest");
  const [scoreFilter, setScoreFilter] = useState("all");

  const loadItem = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${API_URL}/items/${itemId}`);

      if (!response.ok) {
        if (response.status === 404) {
          throw new Error("This item could not be found.");
        }

        throw new Error("Unable to load this item.");
      }

      const data = await response.json();

      setItem(data.item);
      setRatings(data.ratings || []);
      setScoreDistribution(data.score_distribution || []);
      setRelatedItems(data.related_items || []);
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }, [itemId]);

  useEffect(() => {
    loadItem();
  }, [loadItem]);

  const ownRating = ratings.find(
    (rating) => rating.username === user?.username
  );

  useEffect(() => {
    if (ownRating) {
      setScore(String(ownRating.score));
      setReview(ownRating.review || "");
    } else {
      setScore("8.0");
      setReview("");
    }
  }, [ownRating]);

  const visibleRatings = useMemo(() => {
    let result = [...ratings];

    // Apply score filter.
    if (scoreFilter !== "all") {
      result = result.filter((rating) => {
        const value = Number(rating.score);

        switch (scoreFilter) {
          case "0-3":
            return value >= 0 && value < 3;
          case "3-5":
            return value >= 3 && value < 5;
          case "5-7":
            return value >= 5 && value < 7;
          case "7-9":
            return value >= 7 && value < 9;
          case "9-10":
            return value >= 9 && value <= 10;
          default:
            return true;
        }
      });
    }

    // Apply sort order.
    result.sort((a, b) => {
      switch (sortBy) {
        case "oldest":
          return new Date(a.created_at) - new Date(b.created_at);
        case "highest":
          return Number(b.score) - Number(a.score);
        case "lowest":
          return Number(a.score) - Number(b.score);
        case "newest":
        default:
          return new Date(b.created_at) - new Date(a.created_at);
      }
    });

    return result;
  }, [ratings, scoreFilter, sortBy]);

  async function handleSubmit(event) {
    event.preventDefault();

    setFormError("");
    setSuccess("");

    const numericScore = Number(score);

    if (
      !Number.isFinite(numericScore) ||
      numericScore < 0 ||
      numericScore > 10
    ) {
      setFormError("Your score must be between 0 and 10.");
      return;
    }

    setSaving(true);

    try {
      const isEditing = Boolean(ownRating);

      const url = isEditing
        ? `${API_URL}/ratings/${ownRating.id}`
        : `${API_URL}/ratings`;

      const response = await fetch(url, {
        method: isEditing ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(
          isEditing
            ? {
                score: numericScore,
                review: review.trim() || null,
              }
            : {
                item: item.title,
                category: item.category,
                score: numericScore,
                review: review.trim() || null,
              }
        ),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || "Unable to save your rating.");
      }

      setSuccess(
        isEditing
          ? "Your rating has been updated!"
          : "Your rating has been submitted!"
      );

      await loadItem();
    } catch (err) {
      setFormError(err.message || "Something went wrong.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="loading-screen">Loading item...</div>;
  }

  if (error) {
    return (
      <main className="catalog-page">
        <p className="catalog-error">{error}</p>
        <Link to="/explore">Back to Explore</Link>
      </main>
    );
  }

  if (!item) return null;

  const averageScore =
    item.average_score !== null
      ? Number(item.average_score).toFixed(1)
      : "—";

  const maxDistribution = Math.max(
    1,
    ...scoreDistribution.map((entry) => entry.count)
  );

  return (
    <main className="catalog-page item-page">
      <div className="catalog-breadcrumb">
        <Link to="/">Home</Link>
        <span>/</span>
        <Link to="/explore">Explore</Link>
        <span>/</span>
        <span>{item.category}</span>
      </div>

      {/* Item heading */}
      <section className="item-heading">
        <p className="catalog-eyebrow">{item.category}</p>
        <h1>{item.title}</h1>

        {item.description && (
          <p className="item-description">{item.description}</p>
        )}

        <div className="item-statistics">
          <div>
            <strong>{averageScore}</strong>
            <span>Community score</span>
          </div>

          <div>
            <strong>{item.rating_count}</strong>
            <span>
              {item.rating_count === 1 ? "Rating" : "Ratings"}
            </span>
          </div>

          <div>
            <strong>{item.review_count}</strong>
            <span>
              {item.review_count === 1 ? "Review" : "Written reviews"}
            </span>
          </div>
        </div>
      </section>

      {/* Community score distribution */}
      <section className="item-distribution">
        <div className="catalog-section-heading">
          <h2>Community Score Breakdown</h2>
        </div>

        {item.rating_count === 0 ? (
          <p className="catalog-empty">
            There are no community scores to display yet.
          </p>
        ) : (
          <div className="distribution-list">
            {scoreDistribution.map((entry) => (
              <div className="distribution-row" key={entry.score}>
                <span className="distribution-label">
                  {entry.score === 10
                    ? "10"
                    : `${entry.score}–${entry.score}.9`}
                </span>

                <div className="distribution-track">
                  <div
                    className="distribution-fill"
                    style={{
                      width: `${
                        (entry.count / maxDistribution) * 100
                      }%`,
                    }}
                  />
                </div>

                <span className="distribution-count">
                  {entry.count}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* User rating form */}
      <section className="item-rating-form">
        <div className="catalog-section-heading">
          <h2>{ownRating ? "Your Rating" : "Rate This Item"}</h2>
        </div>

        {authLoading ? (
          <p>Checking your login...</p>
        ) : !isLoggedIn ? (
          <div className="catalog-empty">
            <p>Log in to rate this item and share your opinion.</p>
            <Link to="/login">Log in</Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <label htmlFor="item-score">Your score (0–10)</label>

            <input
              id="item-score"
              type="number"
              min="0"
              max="10"
              step="0.1"
              value={score}
              onChange={(event) => setScore(event.target.value)}
              required
            />

            <label htmlFor="item-review">
              Written review (optional)
            </label>

            <textarea
              id="item-review"
              rows="4"
              value={review}
              onChange={(event) => setReview(event.target.value)}
              placeholder="What did you think?"
            />

            {formError && (
              <p className="catalog-error">{formError}</p>
            )}

            {success && (
              <p className="catalog-success">{success}</p>
            )}

            <button type="submit" disabled={saving}>
              {saving
                ? "Saving..."
                : ownRating
                  ? "Update Rating"
                  : "Submit Rating"}
            </button>
          </form>
        )}
      </section>

      {/* Ratings and reviews */}
      <section className="item-reviews">
        <div className="catalog-section-heading">
          <h2>Ratings & Reviews</h2>
          <span>{item.rating_count}</span>
        </div>

        {ratings.length > 0 && (
          <div className="review-controls">
            <div>
              <label htmlFor="review-sort">Sort by</label>
              <select
                id="review-sort"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value)}
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="highest">Highest score</option>
                <option value="lowest">Lowest score</option>
              </select>
            </div>

            <div>
              <label htmlFor="review-filter">Score range</label>
              <select
                id="review-filter"
                value={scoreFilter}
                onChange={(event) =>
                  setScoreFilter(event.target.value)
                }
              >
                <option value="all">All scores</option>
                <option value="9-10">9–10</option>
                <option value="7-9">7–8.9</option>
                <option value="5-7">5–6.9</option>
                <option value="3-5">3–4.9</option>
                <option value="0-3">0–2.9</option>
              </select>
            </div>
          </div>
        )}

        {ratings.length === 0 ? (
          <div className="catalog-empty">
            <h3>No ratings yet</h3>
            <p>Be the first person to rate this item.</p>
          </div>
        ) : visibleRatings.length === 0 ? (
          <div className="catalog-empty">
            <h3>No ratings in this range</h3>
            <p>Try a different score filter.</p>
          </div>
        ) : (
          <div className="catalog-results">
            {visibleRatings.map((rating) => (
              <article className="catalog-rating" key={rating.id}>
                <div className="catalog-rating-top">
                  <Link
                    to={`/users/${encodeURIComponent(rating.username)}`}
                  >
                    @{rating.username}
                  </Link>

                  <strong>
                    {Number(rating.score).toFixed(1)}
                    <span>/10</span>
                  </strong>
                </div>

                {rating.review ? (
                  <p className="catalog-review-text">
                    {rating.review}
                  </p>
                ) : (
                  <p className="catalog-no-review">
                    No written review.
                  </p>
                )}

                <time dateTime={rating.created_at}>
                  {formatDate(rating.created_at)}
                </time>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Related items */}
      <section className="item-related">
        <div className="catalog-section-heading">
          <h2>More in {item.category}</h2>
          <Link to="/explore">Explore all</Link>
        </div>

        {relatedItems.length === 0 ? (
          <div className="catalog-empty">
            <p>There aren't any other rated items in this category yet.</p>
          </div>
        ) : (
          <div className="related-items-grid">
            {relatedItems.map((related) => (
              <Link
                className="related-item-card"
                to={`/items/${related.id}`}
                key={related.id}
              >
                <span className="related-item-category">
                  {related.category}
                </span>

                <h3>{related.title}</h3>

                <div className="related-item-stats">
                  <strong>
                    {Number(related.average_score).toFixed(1)}
                  </strong>
                  <span>
                    {related.rating_count}{" "}
                    {related.rating_count === 1 ? "rating" : "ratings"}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

export default Item;
