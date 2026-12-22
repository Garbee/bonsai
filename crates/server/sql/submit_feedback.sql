-- Choosing a position and inserting the message are one SQLite write.
INSERT INTO feedback (tree_id, position, message, sender_name, recipient_name)
SELECT tree_id, next_position, :message, :sender_name, :recipient_name
FROM growing_trees
WHERE public_id = :public_id
RETURNING id, tree_id, position;
