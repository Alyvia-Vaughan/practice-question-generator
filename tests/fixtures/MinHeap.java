// DSC 30 style example: binary min-heap
import java.util.ArrayList;

/** A min-heap backed by an ArrayList. */
public class MinHeap {
    private ArrayList<Integer> data = new ArrayList<>();

    /** Adds a value and restores the heap property by bubbling up. */
    public void add(int value) {
        data.add(value);
        bubbleUp(data.size() - 1);
    }

    private void bubbleUp(int index) {
        while (index > 0) {
            int parent = (index - 1) / 2;
            if (data.get(parent) <= data.get(index)) break;
            swap(parent, index);
            index = parent;
        }
    }

    /** Removes and returns the smallest value. */
    public int remove() {
        int min = data.get(0);
        int last = data.remove(data.size() - 1);
        if (!data.isEmpty()) {
            data.set(0, last);
            bubbleDown(0);
        }
        return min;
    }

    private void bubbleDown(int index) {
        int size = data.size();
        while (2 * index + 1 < size) {
            int child = 2 * index + 1;
            if (child + 1 < size && data.get(child + 1) < data.get(child)) child++;
            if (data.get(index) <= data.get(child)) break;
            swap(index, child);
            index = child;
        }
    }

    private void swap(int i, int j) {
        int tmp = data.get(i);
        data.set(i, data.get(j));
        data.set(j, tmp);
    }

    public static void main(String[] args) {
        MinHeap heap = new MinHeap();
        int[] values = {5, 3, 8, 1, 9, 2};
        for (int v : values) heap.add(v);
        System.out.println(heap.remove()); // 1
    }
}
