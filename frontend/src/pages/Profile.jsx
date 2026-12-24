
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const API_URL = "http://127.0.0.1:8000";

function Profile() {
  const { username } = useParams();
  const { user, token, isLoggedIn } = useAuth();

  const [profile, setProfile] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [editingRatingId, setEditingRatingId] = useState(null);
  const [editScore, setEditScore] = useState("");
  const [editReview, setEditReview] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [deletingRatingId, setDeletingRatingId] = useState(null);
  const [followStatus, setFollowStatus] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [activeFollowList, setActiveFollowList] = useState(null);
  const [followListUsers, setFollowListUsers] = useState([]);
  const [followListLoading, setFollowListLoading] = useState(false);
  const [followListError, setFollowListError] = useState("");

  const fetchProfile = useCallback(async () => {
    setIsLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${API_URL}/users/${encodeURIComponent(username)}`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Could not load profile.");
      }

      setProfile(data);
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setIsLoading(false);
    }
  }, [username]);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  useEffect(() => {
  if (!isLoggedIn || !token) {
    setFollowStatus(false);
    return;
  }

  let cancelled = false;

  async function fetchFollowStatus() {
    try {
      const response = await fetch(
        `${API_URL}/users/${encodeURIComponent(username)}/follow-status`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!response.ok) {
        throw new Error("Unable to check follow status.");
      }

      const data = await response.json();

      if (!cancelled) {
        setFollowStatus(Boolean(data.following));
      }
    } catch (err) {
      if (!cancelled) {
        setActionError(err.message);
      }
    }
  }

  fetchFollowStatus();

  return () => {
    cancelled = true;
  };
}, [username, token, isLoggedIn]);

  function startEditing(rating) {
    setEditingRatingId(rating.id);
    setEditScore(String(rating.score));
    setEditReview(rating.review || "");
    setActionError("");
    setActionSuccess("");
  }

  async function toggleFollow() {
  if (!token || followLoading) return;

  setFollowLoading(true);
  setActionError("");
  setActionSuccess("");

  try {
    const response = await fetch(
      `${API_URL}/users/${encodeURIComponent(username)}/follow`,
      {
        method: followStatus ? "DELETE" : "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Unable to update follow status.");
    }

    setFollowStatus(!followStatus);
    setActionSuccess(
      followStatus
        ? `You unfollowed ${profileUser.username}.`
        : `You are now following ${profileUser.username}.`
    );

    await fetchProfile();
  } catch (err) {
    setActionError(err.message || "Something went wrong.");
  } finally {
    setFollowLoading(false);
  }
}


async function toggleFollowList(listType) {
  // Clicking the currently open list closes it.
  if (activeFollowList === listType) {
    setActiveFollowList(null);
    setFollowListUsers([]);
    setFollowListError("");
    return;
  }

  setActiveFollowList(listType);
  setFollowListLoading(true);
  setFollowListError("");
  setFollowListUsers([]);

  try {
    const response = await fetch(
      `${API_URL}/users/${encodeURIComponent(username)}/${listType}`
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Could not load users.");
    }

    setFollowListUsers(data);
  } catch (err) {
    setFollowListError(err.message || "Something went wrong.");
  } finally {
    setFollowListLoading(false);
  }
}


  function cancelEditing() {
    setEditingRatingId(null);
    setEditScore("");
    setEditReview("");
    setActionError("");
  }

  async function saveRating(ratingId) {
    const score = Number(editScore);

    if (editScore.trim() === "" || !Number.isFinite(score) || score < 0 || score > 10) {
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
      await fetchProfile();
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
      await fetchProfile();
    } catch (err) {
      setActionError(err.message || "Something went wrong.");
    } finally {
      setDeletingRatingId(null);
    }
  }

  if (isLoading) {
    return (
      <main className="profile-page">
        <p className="profile-message">Loading profile...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="profile-page">
        <Link to="/" className="back-link">← Back to home</Link>
        <div className="profile-error">
          <h2>Profile not found</h2>
          <p>{error}</p>
        </div>
      </main>
    );
  }

  const { user: profileUser, stats, ratings } = profile;
  const isOwnProfile =
    isLoggedIn &&
    user?.username?.toLowerCase() === profileUser.username.toLowerCase();

  const joinDate = new Date(profileUser.created_at).toLocaleDateString(
    undefined,
    { month: "long", year: "numeric" }
  );

  return (
    <main className="profile-page">
      <Link to="/" className="back-link">← Back to home</Link>

      <section className="profile-header">
        <div className="profile-avatar">
          {profileUser.username.charAt(0).toUpperCase()}
        </div>

        <div className="profile-identity">
          <h1>{profileUser.username}</h1>
          <p>Member since {joinDate}</p>
          {isLoggedIn && !isOwnProfile && (
            <button
                className="follow-button"
                onClick={toggleFollow}
                disabled={followLoading}
            >
                {followLoading
                ? "Please wait..."
                : followStatus
                    ? "Following"
                    : "Follow"}
            </button>
            )}
          {isOwnProfile && (
            <span className="own-profile-label">Your profile</span>
          )}
        </div>
        {isLoggedIn && !isOwnProfile && (
          <Link
            to={`/compare/${encodeURIComponent(profileUser.username)}`}
            className="compare-profile-button"
          >
            Compare our taste →
          </Link>
        )}
      </section>

      <section className="profile-stats">
        <div className="stat-card">
          <span className="stat-number">{stats.total_ratings}</span>
          <span className="stat-label">Ratings</span>
        </div>
        
        <button
        type="button"
        className="stat-card stat-card-button"
        onClick={() => toggleFollowList("followers")}
        aria-expanded={activeFollowList === "followers"}
        >
        <span className="stat-number">
            {stats.follower_count ?? 0}
        </span>
        <span className="stat-label">Followers</span>
        </button>

        <button
        type="button"
        className="stat-card stat-card-button"
        onClick={() => toggleFollowList("following")}
        aria-expanded={activeFollowList === "following"}
        >
        <span className="stat-number">
            {stats.following_count ?? 0}
        </span>
        <span className="stat-label">Following</span>
        </button>

        <div className="stat-card">
          <span className="stat-number">
            {stats.average_score !== null
              ? stats.average_score.toFixed(1)
              : "—"}
          </span>
          <span className="stat-label">Average score</span>
        </div>

        <div className="stat-card">
          <span className="stat-number">
            {Object.keys(stats.category_counts).length}
          </span>
          <span className="stat-label">Categories</span>
        </div>
      </section>


    {activeFollowList && (
    <section className="profile-follow-list">
        <div className="follow-list-header">
        <h2>
            {activeFollowList === "followers"
            ? "Followers"
            : "Following"}
        </h2>

        <button
            type="button"
            className="cancel-rating-button"
            onClick={() => {
            setActiveFollowList(null);
            setFollowListUsers([]);
            setFollowListError("");
            }}
        >
            Close
        </button>
        </div>

        {followListLoading ? (
        <p className="empty-message">Loading users...</p>
        ) : followListError ? (
        <p className="rating-action-error">{followListError}</p>
        ) : followListUsers.length === 0 ? (
        <p className="empty-message">
            {activeFollowList === "followers"
            ? "Nobody follows this user yet."
            : "This user isn't following anyone yet."}
        </p>
        ) : (
        <div className="follow-list-users">
            {followListUsers.map((listedUser) => (
            <Link
                key={listedUser.id}
                to={`/users/${encodeURIComponent(listedUser.username)}`}
                className="follow-list-user"
            >
                <span className="follow-list-avatar">
                {listedUser.username.charAt(0).toUpperCase()}
                </span>

                <span>{listedUser.username}</span>

                <span className="follow-list-arrow">→</span>
            </Link>
            ))}
        </div>
        )}
    </section>
    )}


      <section className="profile-categories">
        <h2>Rating breakdown</h2>

        {Object.keys(stats.category_counts).length === 0 ? (
          <p className="empty-message">No ratings yet.</p>
        ) : (
          <div className="category-list">
            {Object.entries(stats.category_counts).map(
              ([category, count]) => (
                <div className="category-stat" key={category}>
                  <span>{category}</span>
                  <strong>{count}</strong>
                </div>
              )
            )}
          </div>
        )}
      </section>

      <section className="profile-ratings">
        <h2>Rating history</h2>

        {actionError && (
          <p className="rating-action-error">{actionError}</p>
        )}

        {actionSuccess && (
          <p className="rating-action-success">{actionSuccess}</p>
        )}

        {ratings.length === 0 ? (
          <p className="empty-message">
            This user hasn't rated anything yet.
          </p>
        ) : (
          <div className="profile-rating-list">
            {ratings.map((rating) => {
              const isEditing = editingRatingId === rating.id;

              return (
                <article className="profile-rating-card" key={rating.id}>
                  <div className="rating-card-main">
                    <div>
                        <h3>
                            <Link
                            to={`/items/${rating.item_id}`}
                            className="profile-item-link"
                            >
                            {rating.item_title}
                            </Link>
                        </h3>

                        <span className="rating-category">
                            {rating.category}
                        </span>
                        </div>

                    {!isEditing && (
                      <div className="rating-score">
                        {Number(rating.score).toFixed(1)}
                        <span>/10</span>
                      </div>
                    )}
                  </div>

                  {isEditing ? (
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
                  ) : (
                    <>
                      {rating.review && (
                        <p className="rating-review">{rating.review}</p>
                      )}

                      <p className="rating-date">
                        {new Date(rating.created_at).toLocaleDateString()}
                      </p>

                      {isOwnProfile && (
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
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}

export default Profile;
