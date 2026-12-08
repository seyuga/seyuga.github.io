use gtk::{glib, prelude::*, subclass::prelude::*};
use std::cell::{Cell, RefCell};

mod imp {
    use super::*;

    #[derive(Default)]
    pub struct ReorderList {
        pub(super) rows: RefCell<Vec<gtk::Box>>,
        pub(super) positions: RefCell<Vec<f64>>,
        pub(super) order: RefCell<Vec<usize>>,
        pub(super) row_height: Cell<i32>,
        pub(super) moving: Cell<bool>,
    }

    #[glib::object_subclass]
    impl ObjectSubclass for ReorderList {
        const NAME: &'static str = "LinvaReorderList";
        type Type = super::ReorderList;
        type ParentType = gtk::Widget;
    }

    impl ObjectImpl for ReorderList {
        fn dispose(&self) {
            for row in self.rows.take() {
                row.unparent();
            }
        }
    }

    impl WidgetImpl for ReorderList {
        fn measure(&self, axis: gtk::Orientation, for_size: i32) -> (i32, i32, i32, i32) {
            let rows = self.rows.borrow();
            let (mut min, mut natural) = (0, 0);
            for row in rows.iter() {
                let (a, b, _, _) = row.measure(axis, for_size);
                min = min.max(a);
                natural = natural.max(b);
            }
            if axis == gtk::Orientation::Vertical {
                // All rows have the same height, including the drop placeholder.
                min = natural * rows.len() as i32;
                natural = min;
            }
            (min, natural, -1, -1)
        }

        fn size_allocate(&self, width: i32, _: i32, _: i32) {
            let (_, natural, _, _) = self.measure(gtk::Orientation::Vertical, width);
            let rows = self.rows.borrow();
            let height = natural / rows.len().max(1) as i32;
            self.row_height.set(height);
            for (row, slot) in rows.iter().zip(self.positions.borrow().iter()) {
                let y = (*slot * f64::from(height)).round() as i32;
                row.size_allocate(&gtk::Allocation::new(0, y, width, height), -1);
            }
        }

        fn snapshot(&self, snapshot: &gtk::Snapshot) {
            let list = self.obj();
            let mut child = list.first_child();
            while let Some(row) = child {
                child = row.next_sibling();
                list.snapshot_child(&row, snapshot);
            }
        }
    }
}

glib::wrapper! {
    pub struct ReorderList(ObjectSubclass<imp::ReorderList>)
        @extends gtk::Widget, @implements gtk::Accessible, gtk::Buildable, gtk::ConstraintTarget;
}

impl ReorderList {
    pub fn new() -> Self {
        glib::Object::new()
    }

    pub fn append(&self, row: &gtk::Box) {
        row.set_parent(self);
        let imp = self.imp();
        let index = imp.rows.borrow().len();
        imp.rows.borrow_mut().push(row.clone());
        imp.order.borrow_mut().push(index);
        imp.positions.borrow_mut().push(index as f64);
    }

    pub fn row_height(&self) -> i32 {
        self.imp().row_height.get().max(1)
    }

    pub fn arrange(&self, slots: Vec<usize>, commit: bool) {
        let imp = self.imp();
        if commit {
            let rows = imp.rows.borrow();
            let mut previous = None;
            for &index in &slots {
                let row = &rows[index];
                row.insert_after(self, previous);
                previous = Some(row);
            }
        }
        let changed = *imp.order.borrow() != slots;
        if changed {
            imp.order.replace(slots);
        }
        if !self.is_mapped() || !self.settings().is_gtk_enable_animations() {
            for (slot, &index) in imp.order.borrow().iter().enumerate() {
                imp.positions.borrow_mut()[index] = slot as f64;
            }
            self.queue_allocate();
        } else if changed && !imp.moving.replace(true) {
            let last_frame = Cell::new(0);
            self.add_tick_callback(move |list, clock| {
                let imp = list.imp();
                let now = clock.frame_time();
                let previous = last_frame.replace(now);
                let elapsed = if previous == 0 {
                    16_667
                } else {
                    now - previous
                };
                let ease = 1.0 - (-(elapsed as f64) / 42_000.0).exp();
                let mut moving = false;
                let animations = list.settings().is_gtk_enable_animations();
                let mut positions = imp.positions.borrow_mut();
                for (slot, &index) in imp.order.borrow().iter().enumerate() {
                    let current = &mut positions[index];
                    let target = slot as f64;
                    let delta = target - *current;
                    if delta.abs() < 0.015 || !animations {
                        *current = target;
                    } else {
                        *current += delta * ease;
                        moving = true;
                    }
                }
                list.queue_allocate();
                if moving {
                    glib::ControlFlow::Continue
                } else {
                    imp.moving.set(false);
                    glib::ControlFlow::Break
                }
            });
        }
    }
}
