package ir.ac.uk.elearn;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;
import com.google.android.material.button.MaterialButton;
import java.util.ArrayList;
import java.util.List;

public class VirtualClassAdapter extends RecyclerView.Adapter<VirtualClassAdapter.ViewHolder> {

    public interface OnJoinVirtualClassListener {
        void onJoinVirtualClass(Course course);
    }

    private final List<Course> courses = new ArrayList<>();
    private final OnJoinVirtualClassListener listener;

    public VirtualClassAdapter(OnJoinVirtualClassListener listener) {
        this.listener = listener;
    }

    public void setCourses(List<Course> list) {
        courses.clear();
        if (list != null) {
            courses.addAll(list);
        }
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public ViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_virtual_class, parent, false);
        return new ViewHolder(v);
    }

    @Override
    public void onBindViewHolder(@NonNull ViewHolder holder, int position) {
        Course course = courses.get(position);
        holder.tvTitle.setText(course.getName());
        holder.tvTeacher.setText("استاد: " + course.getTeacherName() +
                (course.getGroupNo().isEmpty() ? "" : " (گروه " + PersianDateHelper.toPersianDigits(course.getGroupNo()) + ")"));

        String schedule = course.getPresentDesc().replace("\r\n", " • ").replace("\n", " • ").trim();
        if (schedule.endsWith("•")) {
            schedule = schedule.substring(0, schedule.length() - 1).trim();
        }
        if (!schedule.isEmpty()) {
            holder.tvSchedule.setText("🕒 زمان کلاس: " + PersianDateHelper.toPersianDigits(schedule));
            holder.tvSchedule.setVisibility(View.VISIBLE);
        } else {
            holder.tvSchedule.setVisibility(View.GONE);
        }

        if (course.isOnTime()) {
            holder.tvStatusBadge.setText("🟢 فعال");
            holder.tvStatusBadge.setTextColor(0xFF34D399);
            holder.btnJoin.setAlpha(1.0f);
        } else {
            holder.tvStatusBadge.setText("🕒 خارج از ساعت");
            holder.tvStatusBadge.setTextColor(0xFF94A3B8);
            holder.btnJoin.setAlpha(0.85f);
        }

        holder.btnJoin.setOnClickListener(v -> {
            if (listener != null) {
                listener.onJoinVirtualClass(course);
            }
        });
    }

    @Override
    public int getItemCount() {
        return courses.size();
    }

    static class ViewHolder extends RecyclerView.ViewHolder {
        TextView tvTitle, tvTeacher, tvSchedule, tvStatusBadge;
        MaterialButton btnJoin;

        ViewHolder(@NonNull View itemView) {
            super(itemView);
            tvTitle = itemView.findViewById(R.id.tv_vc_course_title);
            tvTeacher = itemView.findViewById(R.id.tv_vc_teacher);
            tvSchedule = itemView.findViewById(R.id.tv_vc_schedule);
            tvStatusBadge = itemView.findViewById(R.id.tv_vc_status_badge);
            btnJoin = itemView.findViewById(R.id.btn_join_vc);
        }
    }
}
