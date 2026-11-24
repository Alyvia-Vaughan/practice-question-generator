# Hashing

Hash tables map keys to buckets.

## Collisions

Chaining stores a list per bucket.

```java
int bucket = key.hashCode() % capacity;
```

## Load factor

Resize when size / capacity > 0.75.
