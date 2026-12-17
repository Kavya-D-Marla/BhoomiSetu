"""Initial Phase 7A PostgreSQL schema.

Revision ID: 0001_initial_phase7a
Revises:
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001_initial_phase7a"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    json_type = postgresql.JSONB(astext_type=sa.Text())
    op.create_table("datasets", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("source_filename", sa.String(255), nullable=False), sa.Column("uploaded_at", sa.DateTime(timezone=True), nullable=False), sa.Column("upload_status", sa.String(30), nullable=False), sa.Column("upload_errors", json_type, nullable=False), sa.Column("upload_warnings", json_type, nullable=False), sa.Column("stats", json_type), sa.Column("column_validation", json_type))
    op.create_table("projects", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("dataset_id", sa.Integer(), sa.ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False), sa.Column("project_id", sa.String(255), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.UniqueConstraint("dataset_id", "project_id", name="uq_project_dataset_id"))
    op.create_index("ix_projects_dataset_id", "projects", ["dataset_id"])
    op.create_table("parcels", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("dataset_id", sa.Integer(), sa.ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False), sa.Column("project_id", sa.String(255), nullable=False), sa.Column("parcel_id", sa.String(255), nullable=False), sa.Column("is_delayed", sa.Boolean(), nullable=False), sa.Column("delay_days", sa.Float()), sa.Column("delay_values", json_type, nullable=False), sa.Column("reasons", json_type, nullable=False), sa.Column("inconsistent", sa.Boolean(), nullable=False), sa.UniqueConstraint("dataset_id", "parcel_id", name="uq_parcel_dataset_id"))
    op.create_index("ix_parcels_dataset_id", "parcels", ["dataset_id"])
    op.create_index("ix_parcels_project_id", "parcels", ["project_id"])
    op.create_index("ix_parcel_project", "parcels", ["project_id"])
    op.create_table("landowners", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("dataset_id", sa.Integer(), sa.ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False), sa.Column("landowner_id", sa.String(255), nullable=False), sa.Column("landowner_name", sa.String(500)), sa.Column("phone_number", sa.String(80)), sa.Column("email", sa.String(320)), sa.Column("address", sa.Text()), sa.UniqueConstraint("dataset_id", "landowner_id", name="uq_landowner_dataset_id"))
    op.create_index("ix_landowners_dataset_id", "landowners", ["dataset_id"])
    op.create_table("parcel_landowners", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("parcel_id_fk", sa.Integer(), sa.ForeignKey("parcels.id", ondelete="CASCADE"), nullable=False), sa.Column("landowner_id_fk", sa.Integer(), sa.ForeignKey("landowners.id", ondelete="CASCADE"), nullable=False), sa.Column("owner_sequence_in_parcel", sa.String(100)), sa.UniqueConstraint("parcel_id_fk", "landowner_id_fk", name="uq_parcel_landowner"))
    op.create_index("ix_parcel_landowners_parcel_id_fk", "parcel_landowners", ["parcel_id_fk"])
    op.create_index("ix_parcel_landowners_landowner_id_fk", "parcel_landowners", ["landowner_id_fk"])
    op.create_table("scheduling_activities", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("project_id", sa.String(255), nullable=False), sa.Column("activity_id", sa.String(255), nullable=False), sa.Column("parcel_id", sa.String(255)), sa.Column("activity_name", sa.String(500), nullable=False), sa.Column("duration_days", sa.Float(), nullable=False), sa.Column("duration_source", sa.String(50), nullable=False), sa.Column("ml_predicted_delay_days", sa.Float()), sa.Column("depends_on", json_type, nullable=False), sa.Column("scheduling_warnings", json_type, nullable=False), sa.UniqueConstraint("project_id", "activity_id", name="uq_schedule_activity"))
    op.create_index("ix_scheduling_activities_project_id", "scheduling_activities", ["project_id"])
    op.create_table("activity_dependencies", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("project_id", sa.String(255), nullable=False), sa.Column("activity_id", sa.String(255), nullable=False), sa.Column("predecessor_activity_id", sa.String(255), nullable=False), sa.UniqueConstraint("project_id", "activity_id", "predecessor_activity_id", name="uq_activity_dependency"))
    op.create_index("ix_activity_dependencies_project_id", "activity_dependencies", ["project_id"])
    op.create_table("scheduling_results", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("project_id", sa.String(255), unique=True, nullable=False), sa.Column("calculated_at", sa.DateTime(timezone=True), nullable=False), sa.Column("result", json_type, nullable=False))
    op.create_table("conversations", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("conversation_id", sa.String(36), unique=True, nullable=False), sa.Column("title", sa.String(200)), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False))
    op.create_table("conversation_messages", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("conversation_id_fk", sa.Integer(), sa.ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False), sa.Column("user_question", sa.Text(), nullable=False), sa.Column("assistant_response", sa.Text(), nullable=False), sa.Column("detected_intent", sa.String(80), nullable=False), sa.Column("referenced_projects", json_type, nullable=False), sa.Column("referenced_parcels", json_type, nullable=False), sa.Column("supporting_data", json_type, nullable=False), sa.Column("response_source", sa.String(40), nullable=False), sa.Column("timestamp", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_conversation_messages_conversation_id_fk", "conversation_messages", ["conversation_id_fk"])
    op.create_table("notifications", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("notification_id", sa.String(36), unique=True, nullable=False), sa.Column("project_id", sa.String(255), nullable=False), sa.Column("parcel_id", sa.String(255), nullable=False), sa.Column("landowner_id", sa.String(255), nullable=False), sa.Column("channel", sa.String(20), nullable=False), sa.Column("recipient", sa.String(320), nullable=False), sa.Column("subject", sa.String(200)), sa.Column("message", sa.Text(), nullable=False), sa.Column("reasons", json_type, nullable=False), sa.Column("recommendation_actions", json_type, nullable=False), sa.Column("message_template_version", sa.String(100), nullable=False), sa.Column("approval_status", sa.String(30), nullable=False), sa.Column("approved_by_officer_id", sa.String(255)), sa.Column("approved_at", sa.DateTime(timezone=True)), sa.Column("delivery_status", sa.String(30), nullable=False), sa.Column("provider_reference_id", sa.String(255)), sa.Column("submission_timestamp", sa.DateTime(timezone=True)), sa.Column("failure_reason", sa.String(500)), sa.Column("idempotency_key", sa.String(255), unique=True), sa.Column("simulated", sa.Boolean(), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_notifications_project_id", "notifications", ["project_id"])
    op.create_index("ix_notifications_parcel_id", "notifications", ["parcel_id"])
    op.create_index("ix_notifications_landowner_id", "notifications", ["landowner_id"])
    op.create_table("notification_approvals", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("notification_id_fk", sa.Integer(), sa.ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False), sa.Column("officer_id", sa.String(255), nullable=False), sa.Column("approved_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_notification_approvals_notification_id_fk", "notification_approvals", ["notification_id_fk"])
    op.create_table("notification_delivery_events", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("notification_id_fk", sa.Integer(), sa.ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False), sa.Column("provider_reference_id", sa.String(255)), sa.Column("delivery_status", sa.String(30), nullable=False), sa.Column("failure_reason", sa.String(500)), sa.Column("received_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_notification_delivery_events_notification_id_fk", "notification_delivery_events", ["notification_id_fk"])


def downgrade():
    op.drop_table("notification_delivery_events")
    op.drop_table("notification_approvals")
    op.drop_table("notifications")
    op.drop_table("conversation_messages")
    op.drop_table("conversations")
    op.drop_table("scheduling_results")
    op.drop_table("activity_dependencies")
    op.drop_table("scheduling_activities")
    op.drop_table("parcel_landowners")
    op.drop_table("landowners")
    op.drop_table("parcels")
    op.drop_table("projects")
    op.drop_table("datasets")
